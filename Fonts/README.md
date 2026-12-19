Static cuts made by `tooling/fonts/build.py`. Each file merges a Latin face
with a CJK face, because React Native cannot set a fallback font per script:

| File         | Latin        | Chinese and Japanese  |
| ------------ | ------------ | --------------------- |
| Tupa-Display | Gabarito 800 | LXGW Marker Gothic    |
| Tupa-Text    | Gabarito 400 | Chiron GoRound TC 400 |
| Tupa-Strong  | Gabarito 600 | Chiron GoRound TC 600 |

The CJK part covers GB 2312, common Big5 and JIS X 0208. Korean and rarer
characters fall back to the system font.

All three sources are under the SIL Open Font License 1.1 (see `licenses/`).
The cuts are renamed "Tupa …" as the license requires for modified versions.
