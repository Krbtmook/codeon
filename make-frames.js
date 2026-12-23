/* 포토부스 사진 틀을 js/frame-data.js 로 묶습니다. assets/photo 의 그림이나 data.js 의 photoFrames 를 고쳤으면 `node make-frames.js` 를 실행하세요.
 * (index.html 을 두 번 눌러 열면 브라우저가 그림 파일을 합성에 쓰지 못하게 막아서, 태블릿 촬영에는 글자로 바꾼 그림을 씁니다) */
var fs = require('fs'), path = require('path'), DATA = require('./js/data.js'), out = {};
DATA.photoFrames.forEach(function (f) { out[f.id] = 'data:image/' + (/png$/i.test(f.file) ? 'png' : 'jpeg') + ';base64,' + fs.readFileSync(path.join(__dirname, f.file)).toString('base64'); });
fs.writeFileSync(path.join(__dirname, 'js/frame-data.js'), '/* 자동 생성: node make-frames.js */\nwindow.CODEON_FRAMES = ' + JSON.stringify(out) + ';\n');
console.log(Object.keys(out).length + '장을 js/frame-data.js 에 묶었습니다.');
