# Offline dictation

Tupa Trip bundles the multilingual Whisper Tiny Q5_1 model for spoken language identification and fallback transcription. The selected locale is used with Apple Speech on device when available. Speech never goes to a hosted model. Temporary recording files are removed after transcription or cancellation. The capture sheet retains samples in memory to let the user retry another language.

- [Model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-tiny-q5_1.bin) SHA-256 `818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7`
- [Whisper](https://github.com/openai/whisper) and [whisper.cpp](https://github.com/ggml-org/whisper.cpp) are MIT licensed. The runtime is pinned by checksum in Package.swift.
