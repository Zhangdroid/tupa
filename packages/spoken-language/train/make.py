"""Makes the model again: python make.py <folder>. See README.md for what the folder holds."""

import glob, os, sys, warnings
from multiprocessing import Pool
import numpy as np, soundfile, torch
from model import LANGUAGES, load

FLEURS = ['cmn_hans_cn', 'en_us', 'ja_jp', 'ko_kr', 'fr_fr', 'de_de', 'es_419']
LENGTHS = (16000, 24000, 32000, 48000)


def disturb(x, r):
    # A telephone, a noisy room, an echo.
    if r.random() < 0.35:
        F = np.fft.rfft(x)
        f = np.fft.rfftfreq(len(x), 1 / 16000)
        lo, hi = r.uniform(50, 300), r.uniform(3400, 7500)
        F *= 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 8)
        x = np.fft.irfft(F, len(x))
    if r.random() < 0.6:
        n = np.fft.rfft(r.standard_normal(len(x)))
        f = np.arange(len(n)) + 1
        n = np.fft.irfft(n / f ** r.uniform(0, 0.8), len(x))
        s = 10 ** (-r.uniform(5, 35) / 20)
        x = x + n * s * x.std() / max(n.std(), 1e-9)
    if r.random() < 0.3:
        d = int(r.uniform(300, 2400))
        h = np.exp(-np.arange(d) / (d / 5)) * r.standard_normal(d)
        h[0] = 4
        x = np.convolve(x, h / 4)[: len(x)]
    return (x / max(np.abs(x).max(), 1e-6) * r.uniform(0.05, 0.9)).astype('float32')


def cut(job):
    file, language, test, seed = job
    r = np.random.default_rng(seed)
    try:
        x, _ = soundfile.read(file, dtype='float32')
    except Exception:
        return []  # The archive may end in the middle of a file.
    loud = np.convolve(x**2, np.ones(800) / 800, 'same')
    loud = np.flatnonzero(loud > max(loud.max() * 0.02, 1e-6))
    if len(loud) < 8000:
        return []
    start, end = max(0, loud[0] - 1600), loud[-1]
    if test:
        return [(x[start : start + n], language) for n in LENGTHS if len(x) - start >= n]
    out = []
    for turn in range(3):
        n = int(r.choice(LENGTHS, p=(0.25, 0.35, 0.25, 0.15)))
        at = start if turn == 0 else int(r.integers(start, max(start, end - n) + 1))
        y = x[at : at + n]
        y = np.pad(y, (0, n - len(y)))
        if y.std() > 1e-4:
            out.append((disturb(y, r) if turn else y, language))
    return out


@torch.no_grad()
def features(model, cuts):
    heard, guess = np.zeros((len(cuts), 3072), 'float32'), np.zeros((len(cuts), 7), 'float32')
    for n in LENGTHS:
        own = [i for i, (x, _) in enumerate(cuts) if len(x) == n]
        for at in range(0, len(own), 32):
            some = own[at : at + 32]
            a, b = model.features(torch.tensor(np.stack([cuts[i][0] for i in some])).float())
            heard[some], guess[some] = a.numpy(), b.numpy()
    return torch.tensor(heard), torch.tensor(guess), torch.tensor([c for _, c in cuts])


def fit(model, x, y):
    middle, spread = x.mean(0), x.std(0) + 1e-6
    x = (x - middle) / spread
    layer = torch.nn.Linear(x.shape[1], 7)
    torch.nn.init.zeros_(layer.weight)
    steps = torch.optim.LBFGS(
        layer.parameters(), max_iter=120, history_size=20, line_search_fn='strong_wolfe'
    )

    def loss():
        steps.zero_grad()
        # A strong pull to zero, or it learns the microphones of the recordings.
        value = (
            torch.nn.functional.cross_entropy(layer(x), y, label_smoothing=0.02)
            + 0.15 * (layer.weight**2).sum() / 7
        )
        value.backward()
        return value

    steps.step(loss)
    with torch.no_grad():
        model.head.weight.copy_(layer.weight / spread)
        model.head.bias.copy_(layer.bias - (layer.weight / spread) @ middle)


def onnx(model, folder):
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from onnxruntime.quantization.shape_inference import quant_pre_process

    a, b = f'{folder}/whole.onnx', f'{folder}/plain.onnx'
    torch.onnx.export(
        model,
        (torch.randn(1, 24000) * 0.1,),
        a,
        input_names=['sound'],
        output_names=['scores'],
        dynamic_axes={'sound': {1: 'samples'}},
        opset_version=17,
        dynamo=False,
    )
    quant_pre_process(a, b, skip_symbolic_shape=True)
    quantize_dynamic(
        b,
        '../src/spoken-language.onnx',
        weight_type=QuantType.QInt8,
        per_channel=True,
        op_types_to_quantize=['MatMul'],
    )


def test(cuts):
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 1
    session = onnxruntime.InferenceSession('../src/spoken-language.onnx', options)
    right = {n: [] for n in LENGTHS}
    for x, language in cuts:
        right[len(x)].append(
            session.run(None, {'sound': x[None].astype('float32')})[0].argmax() == language
        )
    for n, all in right.items():
        print(f'{n / 16000} s: {np.mean(all):.3f} of {len(all)}')


if __name__ == '__main__':
    folder = sys.argv[1]
    warnings.filterwarnings('ignore')
    r = np.random.default_rng(1)
    jobs = {False: [], True: []}
    for index, name in enumerate(FLEURS):
        for part in ('dev', 'train', 'test'):
            files = sorted(glob.glob(f'{folder}/{name}/audio/{part}/*.wav'))
            r.shuffle(files)
            jobs[part == 'test'] += [
                (f, index, part == 'test', int(r.integers(1 << 31)))
                for f in files[: 150 if part == 'test' else 1000]
            ]
    with Pool() as pool:
        cuts = {
            test: [c for some in pool.map(cut, job, chunksize=8) for c in some]
            for test, job in jobs.items()
        }
    model = load(folder)
    model.pos = model.pos[:300].clone()  # Three seconds and a half need 175.
    x, _, y = features(model, cuts[False])
    fit(model, x, y)
    torch.save(model.state_dict(), f'{folder}/spoken.pt')
    onnx(model, folder)
    test(cuts[True])
