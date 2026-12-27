# Point and Read 点读

Point at a sentence in a picture book and hear it read aloud, in English or Mandarin.
Reading, finger tracking and speech all run on the phone or iPad. No account, no AI service, and no pictures or sound leave the device.
On x.yingyingz.com, Google Analytics counts visits; it gets no pictures, sound or book text. Copies on other websites do not count anything.

- `docs/` is the finished web app, ready to be served from any web folder over https.
- `dev/` holds the source and test scripts. The scripts use paths from the machine they were written on.

把手指放在绘本的句子下面，就能听到朗读，支持英文和中文。全部在手机或 iPad 上运行，画面和声音不会上传。

Built with PP-OCRv5 and MediaPipe (Apache 2.0), ONNX Runtime Web and pinyin-pro (MIT), espeak-ng (GPL 3), and the two voices below.

## Voices 声音来源

| Voice | Source | Licence |
|---|---|---|
| Chinese 中文 | [matcha_tts_zh_en_20251010](https://modelscope.cn/models/dengcunqin/matcha_tts_zh_en_20251010) by dengcunqin on ModelScope, with its Vocos vocoder, downloaded through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Apache 2.0. The author's page says the weights are free for commercial use |
| English 英文 | [Kitten TTS Nano 0.8](https://huggingface.co/KittenML/kitten-tts-nano-0.8-fp32) by KittenML | Apache 2.0 |

The voice models were converted to smaller files for the web. Neither page says whose recordings the voices were trained on.

## Put it on a website

On the web server, over SSH (replace `example.com` with the website's folder):

```
git clone --depth 1 https://github.com/yingyingzux/point-and-read.git ~/point-and-read
ln -s ~/point-and-read/docs ~/example.com/point-and-read
```

Then open `https://example.com/point-and-read/`. To update later: `git -C ~/point-and-read pull`.
The camera and offline use need https.
