# 点读 Point and Read

点读绘本，点读招牌，中文和英文都可以。手指放在句子下面，或者点屏幕上的句子，就能听到朗读。
Point at a sentence in a picture book or on a sign, or tap it on the screen, and hear it read aloud, in Chinese or English.

**打开就能用 Try it: https://x.yingyingz.com/point-and-read/**

<img src="media/demo.gif" width="300" alt="点读朗读中文和英文样页，读到哪个字，哪个字就亮起来">

Reading, finger tracking and speech all run on the phone or iPad. No account, no AI service, and no pictures or sound leave the device.
On x.yingyingz.com, Google Analytics counts visits; it gets no pictures, sound or book text. Copies on other websites do not count anything.

- `docs/` is the finished web app, ready to be served from any web folder over https.
- `dev/` holds the source and test scripts. The scripts use paths from the machine they were written on.

全部在手机或 iPad 上运行，画面和声音不会上传。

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
Serve the files as they are: the app saves only files whose contents match the list in `docs/sw.js`, so an edited or minified copy will not work offline.

## Updates 更新

People who already use it download only the files that changed. The new version is saved in the background and used the next time the app is opened; whoever is reading is not interrupted. If the download fails or there is no internet, the saved version stays.
已经在用的人只下载有变化的文件。新版在后台存好，下次打开才换上，不会打断正在读的人。

Licences of everything used: `docs/licences.txt`.
