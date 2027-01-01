# Which language does someone speak?

A small model that listens to one to three seconds of speech and tells which of the languages of Tupa it is. It runs in the browser and on the phone, so no voice leaves the device. The words themselves come from the recognizer of the browser or of iOS, which has to know the language first.

Apps do not use this package. They use `useDictation` in [web app library](../../web/app/src/voice) and `Dictation` in [Apple app UI](../../apple/app-ui/Sources/TupaAppUI/Dictation.swift), which listen, choose the language and show only the right text.

| File                                             | For                                                          |
| ------------------------------------------------ | ------------------------------------------------------------ |
| `src/spoken-language.onnx`                       | Browsers, 18.6 MB. The runtime around it is 3.9 MB zipped.   |
| `apple/Sources/SpokenLanguage.mlpackage`         | iPhone and Mac, 16 MB                                        |
| `src/decide.ts` and `apple/Sources/Decide.swift` | When to look, and how the languages of the person count      |
| `shared/zh.wav`                                  | A real voice for the [flows](../../../docs/testing/flows.md) |

A browser fetches the model when someone first presses the microphone, and keeps it.

## How well it works

Share of recordings that it got right, out of seven languages. They were not among the ones it learned from.

| After | Right |
| ----- | ----- |
| 1 s   | 0.846 |
| 1.5 s | 0.941 |
| 2 s   | 0.963 |
| 3 s   | 0.988 |

Other recordings, with telephones and noise, are harder: 0.89 after 1.5 seconds. A language that the person uses anyway counts four times as much, and at the end the whole recording is judged once more. With Chinese and English as their languages, 28 of 28 recordings in seven languages ended in the right one.

It does not know other languages, and takes Cantonese for Chinese.

## Make it again

`train/make.py` starts from Whisper Tiny and corrects its guess for short speech with about 7,000 recordings. It takes four minutes on four cores, without a graphics card.

1. Make a folder. Put `tiny-encoder.onnx` and `tiny-decoder.onnx` from [this archive](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-tiny.tar.bz2) into it.
2. For each of `cmn_hans_cn`, `en_us`, `ja_jp`, `ko_kr`, `fr_fr`, `de_de` and `es_419` fetch the first gigabyte of the recordings. `tar` complains about the end that is missing.

   ```sh
   curl -s -r 0-1000000000 https://storage.googleapis.com/xtreme_translations/FLEURS102/de_de.tar.gz | tar xz
   ```

3. Run `python make.py <folder>` in `train`, with torch, onnx, onnxruntime, numpy and soundfile. Then run `python apple.py <folder>` with coremltools and torch 2.7.

On a Mac, this tries the Apple model on recordings, from `packages/shared/spoken-language`. `swift test` cannot build the model.

```sh
TEST_RUNNER_TUPA_VOICES=<folder with zh-1.wav, en-1.wav and so on> \
  xcodebuild test -scheme TupaSpoken -destination platform=macOS
```
