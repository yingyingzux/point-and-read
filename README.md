# Point and Read 点读

Point at a sentence in a picture book and hear it read aloud, in English or Mandarin.
Reading, finger tracking and speech all run on the phone or iPad. No account, no AI service, and no pictures or sound leave the device.

- `docs/` is the finished web app, ready for GitHub Pages.
- `dev/` holds the source and test scripts. The scripts use paths from the machine they were written on.

把手指放在绘本的句子下面，就能听到朗读，支持英文和中文。全部在手机或 iPad 上运行，画面和声音不会上传。

Built with PP-OCRv5 and MediaPipe (Apache 2.0), ONNX Runtime Web and pinyin-pro (MIT), espeak-ng (GPL 3), and a Matcha-TTS voice from the sherpa-onnx collection.
