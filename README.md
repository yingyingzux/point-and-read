# Point and Read 点读

Point at a sentence in a picture book and hear it read aloud, in English or Mandarin.
Reading, finger tracking and speech all run on the phone or iPad. No account, no AI service, and no pictures or sound leave the device.
On x.yingyingz.com, Google Analytics counts visits; it gets no pictures, sound or book text. Copies on other websites do not count anything.

- `docs/` is the finished web app, ready to be served from any web folder over https.
- `home/` is the front page of the website that hosts it.
- `dev/` holds the source and test scripts. The scripts use paths from the machine they were written on.

把手指放在绘本的句子下面，就能听到朗读，支持英文和中文。全部在手机或 iPad 上运行，画面和声音不会上传。

Built with PP-OCRv5 and MediaPipe (Apache 2.0), ONNX Runtime Web and pinyin-pro (MIT), espeak-ng (GPL 3), Kitten TTS (Apache 2.0, English voice), and a Chinese Matcha-TTS voice from the sherpa-onnx collection, whose author states no licence.

## Put it on a website

On the web server, over SSH (replace `example.com` with the website's folder):

```
git clone --depth 1 https://github.com/yingyingzux/point-and-read.git ~/point-and-read
ln -s ~/point-and-read/docs ~/example.com/point-and-read
```

Then open `https://example.com/point-and-read/`. To update later: `git -C ~/point-and-read pull`.
The camera and offline use need https.
