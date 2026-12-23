"""Writes the model for Apple devices from the spoken.pt of make.py: python apple.py <folder>.

coremltools needs an older PyTorch than make.py, such as 2.7, so it has its own environment.
"""

import sys
import numpy as np, torch, coremltools as ct
import coremltools.converters.mil.frontend.torch.ops as ops
import coremltools.optimize.coreml as smaller
from coremltools.converters.mil import Builder as mb
from model import load


def cast(context, node, dtype, name):
    # The one in coremltools 9 fails on a list with one number.
    x = ops._get_inputs(context, node, expected=1)[0]
    if x.can_be_folded_to_const():
        return context.add(mb.const(val=dtype(np.asarray(x.val).item()), name=node.name), node.name)
    if len(x.shape) > 0:
        x = mb.squeeze(x=x, name=node.name + '_item')
    context.add(mb.cast(x=x, dtype=name, name=node.name), node.name)


ops._cast = cast

folder = sys.argv[1]
model = load(folder)
model.pos = torch.zeros(300, 384)
model.load_state_dict(torch.load(f'{folder}/spoken.pt'))
traced = torch.jit.trace(model, torch.randn(1, 24000) * 0.1, check_trace=False)
sound = ct.TensorType(
    'sound', ct.EnumeratedShapes([[1, n] for n in (16000, 24000, 32000, 48000)], default=[1, 24000])
)
package = ct.convert(
    traced,
    inputs=[sound],
    outputs=[ct.TensorType('scores')],
    minimum_deployment_target=ct.target.iOS17,
    compute_precision=ct.precision.FLOAT32,
    convert_to='mlprogram',
)
package = smaller.linear_quantize_weights(
    package,
    smaller.OptimizationConfig(
        global_config=smaller.OpLinearQuantizerConfig(
            mode='linear_symmetric', weight_threshold=2048
        )
    ),
)
package.short_description = (
    'Which of seven languages someone speaks: zh, en, ja, ko, fr, de, es. From Whisper Tiny (MIT).'
)
package.save('../apple/Sources/SpokenLanguage.mlpackage')
