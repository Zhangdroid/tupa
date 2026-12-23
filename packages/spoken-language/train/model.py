"""Whisper Tiny, cut down to one question: which of seven languages is spoken?

Its encoder stays. Of its decoder one step stays, which guesses the token of the language. A linear
layer on what the encoder heard corrects that guess for short speech. Sound goes in as it is, so
neither the web nor the phone needs code of its own for the spectrum.
"""

import numpy as np, onnx, torch, torch.nn as nn, torch.nn.functional as F
from onnx import numpy_helper as H

LANGUAGES = ['zh', 'en', 'ja', 'ko', 'fr', 'de', 'es']


def mel80():
    f = np.linspace(0, 8000, 201)

    def h2m(h):
        h = np.asarray(h, float)
        r = h / (200 / 3)
        return np.where(h >= 1000, 15 + np.log(np.maximum(h, 1e-9) / 1000) / (np.log(6.4) / 27), r)

    def m2h(x):
        return np.where(x >= 15, 1000 * np.exp((np.log(6.4) / 27) * (x - 15)), x * 200 / 3)

    p = m2h(np.linspace(h2m(0), h2m(8000), 82))
    W = np.zeros((80, 201))
    for i in range(80):
        W[i] = (
            np.maximum(
                0,
                np.minimum((f - p[i]) / (p[i + 1] - p[i]), (p[i + 2] - f) / (p[i + 2] - p[i + 1])),
            )
            * 2
            / (p[i + 2] - p[i])
        )
    return W


class Block(nn.Module):
    def __init__(s, d=384):
        super().__init__()
        s.l1 = nn.LayerNorm(d)
        s.q = nn.Linear(d, d)
        s.k = nn.Linear(d, d, bias=False)
        s.v = nn.Linear(d, d)
        s.o = nn.Linear(d, d)
        s.l2 = nn.LayerNorm(d)
        s.a = nn.Linear(d, 4 * d)
        s.b = nn.Linear(4 * d, d)

    def forward(s, x):
        y = s.l1(x)
        n = x.shape[1]
        h = lambda t: t.reshape(x.shape[0], -1, 6, 64).transpose(1, 2)
        w = torch.softmax(h(s.q(y)) @ h(s.k(y)).transpose(2, 3) * 0.125, -1)
        x = x + s.o((w @ h(s.v(y))).transpose(1, 2).reshape(x.shape[0], -1, 384))
        return x + s.b(F.gelu(s.a(s.l2(x))))


class Guess(nn.Module):
    """One step of the decoder of Whisper: which language token follows the start token."""

    def __init__(s, d=384):
        super().__init__()
        s.l1 = nn.LayerNorm(d)
        s.own = nn.Linear(d, d)
        s.l3 = nn.LayerNorm(d)
        s.q = nn.Linear(d, d)
        s.o = nn.Linear(d, d)
        s.l2 = nn.LayerNorm(d)
        s.a = nn.Linear(d, 4 * d)
        s.b = nn.Linear(4 * d, d)

    def forward(s, x, k, v):
        x = x + s.own(s.l1(x))
        h = lambda t: t.reshape(x.shape[0], -1, 6, 64).transpose(1, 2)
        w = torch.softmax(h(s.q(s.l3(x))) @ h(k).transpose(2, 3) * 0.125, -1)
        x = x + s.o((w @ h(v)).transpose(1, 2).reshape(x.shape[0], -1, 384))
        return x + s.b(F.gelu(s.a(s.l2(x))))


class Spoken(nn.Module):
    """PCM at 16 kHz, 1 x samples -> 1 x 7 scores."""

    def __init__(s, W):
        super().__init__()
        t = torch.arange(400) / 16000 * 2 * np.pi
        win = torch.hann_window(400)
        f = torch.arange(201) * 40.0
        s.register_buffer(
            'dft',
            torch.cat([torch.cos(f[:, None] * t) * win, torch.sin(f[:, None] * t) * win])[
                :, None
            ].float(),
        )
        s.register_buffer('mel', torch.tensor(W).float())
        s.c1 = nn.Conv1d(80, 384, 3, padding=1)
        s.c2 = nn.Conv1d(384, 384, 3, stride=2, padding=1)
        s.register_buffer('pos', torch.zeros(1500, 384))
        s.blocks = nn.ModuleList(Block() for _ in range(4))
        s.ln = nn.LayerNorm(384)
        s.proj = nn.Linear(384, 1536, bias=False)
        s.head = nn.Linear(3072, 7)
        s.values = nn.Linear(384, 1536)
        s.guess = nn.ModuleList(Guess() for _ in range(4))
        s.register_buffer('begin', torch.zeros(1, 1, 384))
        s.after = nn.LayerNorm(384)
        s.languages = nn.Linear(384, 7, bias=False)

    def features(s, x):
        # Half a second of silence after the words, as the encoder knows from its training.
        n = -25  # the half second of silence below
        x = x * 0.5 / torch.clamp(x.abs().amax(1, keepdim=True), min=1e-4)
        x = F.pad(x, (200, 8200))
        y = F.conv1d(x[:, None], s.dft, stride=160)[:, :, :-1]
        p = y[:, :201] ** 2 + y[:, 201:] ** 2
        m = torch.log10(torch.clamp(torch.matmul(s.mel, p), min=1e-10))
        m = (torch.maximum(m, m.amax((1, 2), keepdim=True) - 8) + 4) / 4
        z = F.gelu(s.c2(F.gelu(s.c1(m)))).transpose(1, 2)
        z = z + s.pos[: z.shape[1]]
        for b in s.blocks:
            z = b(z)
        z = s.ln(z)
        k = s.proj(z)
        v = s.values(z)
        y = s.begin.expand(x.shape[0], 1, 384)
        for i, g in enumerate(s.guess):
            y = g(y, k[:, :, i * 384 : i * 384 + 384], v[:, :, i * 384 : i * 384 + 384])
        z = k[:, :n]
        u = z.mean(1)
        return torch.cat(
            [u, torch.sqrt(((z - u[:, None]) ** 2).mean(1) + 1e-8)], 1
        ), torch.log_softmax(s.languages(s.after(y))[:, 0], 1)

    def forward(s, x):
        f, w = s.features(x)
        return torch.log_softmax(torch.log_softmax(s.head(f), 1) + 0.5 * w, 1)


def load(folder):
    P = f'{folder}/tiny-encoder.onnx'
    m = onnx.load(P)
    I = {t.name: torch.tensor(H.to_array(t).copy()) for t in m.graph.initializer}
    s = Spoken(mel80())
    sd = {}
    use = {}
    for n in m.graph.node:
        for i in n.input:
            use.setdefault(i, []).append(n)
    names = {
        'attn/query': 'q',
        'attn/key': 'k',
        'attn/value': 'v',
        'attn/out': 'o',
        'mlp/mlp.0': 'a',
        'mlp/mlp.2': 'b',
    }
    keys = []
    vals = []
    for n in m.graph.node:
        if n.op_type != 'MatMul' or n.input[1] not in I:
            continue
        o = n.output[0]
        w = I[n.input[1]].T
        if o.startswith('/key'):
            keys.append(w)
            continue
        if o.startswith('/value'):
            vals.append((w, next(I[x] for x in use[o][0].input if x in I)))
            continue
        i = o.split('blocks.')[1][0]
        q = f"blocks.{i}." + next(v for k, v in names.items() if k in o)
        sd[q + '.weight'] = w
        add = [x for x in use[o] if x.op_type == 'Add']
        if add:
            sd[q + '.bias'] = next(I[x] for x in add[0].input if x in I)
    sd['proj.weight'] = torch.cat(keys)
    sd['values.weight'] = torch.cat([w for w, _ in vals])
    sd['values.bias'] = torch.cat([b for _, b in vals])
    m2 = onnx.load(P.replace('encoder', 'decoder'))
    J = {t.name: torch.tensor(H.to_array(t).copy()) for t in m2.graph.initializer}
    use = {}
    for n in m2.graph.node:
        for i in n.input:
            use.setdefault(i, []).append(n)
    L = []
    for n in m2.graph.node:
        if n.op_type == 'MatMul' and n.input[1] in J and n.input[1].startswith('onnx::'):
            add = [x for x in use[n.output[0]] if x.op_type == 'Add']
            L.append(
                (
                    J[n.input[1]].T,
                    next((J[x] for x in add[0].input if x in J), None) if add else None,
                )
            )
    assert len(L) == 32
    for i in range(4):
        _, _, v, o, cq, co, a, b = L[i * 8 : i * 8 + 8]
        g = f'guess.{i}.'
        sd[g + 'own.weight'] = o[0] @ v[0]
        sd[g + 'own.bias'] = o[0] @ v[1] + o[1]
        for t, q in (('q', cq), ('o', co), ('a', a), ('b', b)):
            sd[g + t + '.weight'], sd[g + t + '.bias'] = q
        for t, r in (('attn_ln', 'l1'), ('cross_attn_ln', 'l3'), ('mlp_ln', 'l2')):
            for p in ('weight', 'bias'):
                sd[g + f'{r}.{p}'] = J[f'textDecoder.blocks.{i}.{t}.{p}']
    E = J['textDecoder.token_embedding.weight']
    sd['begin'] = (E[50258] + J['textDecoder.positional_embedding'][0])[None, None]
    for p in ('weight', 'bias'):
        sd['after.' + p] = J['textDecoder.ln.' + p]
    sd['languages.weight'] = E[[50260, 50259, 50266, 50264, 50265, 50261, 50262]]
    for i in range(4):
        for t, r in (('attn_ln', 'l1'), ('mlp_ln', 'l2')):
            for p in ('weight', 'bias'):
                sd[f'blocks.{i}.{r}.{p}'] = I[f'audioEncoder.blocks.{i}.{t}.{p}']
    for p in ('weight', 'bias'):
        sd['ln.' + p] = I['audioEncoder.ln_post.' + p]
    sd['pos'] = I['audioEncoder.positional_embedding']
    for c, (w, b) in (('c1', ('834', '835')), ('c2', ('836', '837'))):
        sd[c + '.weight'] = I['onnx::Conv_' + w]
        sd[c + '.bias'] = I['onnx::Conv_' + b]
    r = s.load_state_dict(sd, strict=False)
    assert (
        set(r.missing_keys) == {'dft', 'mel', 'head.weight', 'head.bias'} and not r.unexpected_keys
    ), r
    return s.eval()
