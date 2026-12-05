const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const esbuild = require('esbuild');

const root = __dirname;
const dist = path.join(root, 'dist');
const assets = path.join(dist, 'assets');
const template = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const marker = '<meta name="generator" content="cncap-lighting-workbench">';
const stylesheetTag = /<link rel="stylesheet" href="([^"]+)">/;
const scriptTag = /<script src="([^"]+)"([^>]*)><\/script>/g;
const compiled = esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: {
    app: 'src/entry.js',
    site: 'src/style.css',
    worker: 'src/worker.js',
    'oem-engine.bundle': 'src/engine/oem.js',
    'react-ui.bundle': 'src/App.jsx'
  },
  bundle: true,
  target: 'es2022',
  format: 'iife',
  minify: true,
  define: {'process.env.NODE_ENV': '"production"'},
  legalComments: 'inline',
  write: false,
  outdir: dist
});
const licenseTexts = new Set(['react', 'react-dom', 'scheduler'].map(name => {
  const directory = path.dirname(require.resolve(name + '/package.json'));
  return fs.readFileSync(path.join(directory, 'LICENSE'), 'utf8').trim();
}));
const licenses = '/* React, React DOM, Scheduler\n' + [...licenseTexts].join('\n\n') + '\n*/\n';
const files = Object.fromEntries(compiled.outputFiles.map(output => [path.basename(output.path), output.text]));

function hash(contents) {
  return createHash('sha256').update(contents).digest('hex').slice(0, 16);
}

// Publish the document last so its referenced assets are present even during a rebuild.
function replaceFile(filename, contents) {
  const temp = filename + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, contents, {flag: 'wx'});
    fs.renameSync(temp, filename);
  } finally {
    fs.rmSync(temp, {force: true});
  }
}

function ensureDirectory(directory) {
  if (!fs.existsSync(directory)) fs.mkdirSync(directory);
  if (!fs.lstatSync(directory).isDirectory()) throw Error('输出路径需要独立目录：' + directory);
}

function publishAsset(file, contents) {
  const {name, ext} = path.parse(file);
  const filename = name + '-' + hash(contents) + ext;
  const destination = path.join(assets, filename);
  if (fs.existsSync(destination)) {
    if (!fs.lstatSync(destination).isFile() || !fs.readFileSync(destination).equals(Buffer.from(contents))) {
      throw Error('已有同名文件内容与构建不一致：' + destination);
    }
  } else {
    replaceFile(destination, contents);
  }
  return './assets/' + filename;
}

function buildSite() {
  ensureDirectory(dist);
  ensureDirectory(assets);
  const index = path.join(dist, 'index.html');
  const previous = fs.existsSync(index) ? fs.readFileSync(index, 'utf8') : null;
  if (previous !== null && !previous.includes(marker)) throw Error('dist/index.html 已存在且来自其他来源：' + index);

  const app = publishAsset('app.js', licenses + files['app.js']);
  const css = publishAsset('site.css', files['site.css']);
  const worker = publishAsset('worker.js', files['worker.js']);
  const html = template
    .replace(stylesheetTag, () => marker + '\n  <meta name="cncap-worker" content="' + worker +
      '">\n  <link rel="stylesheet" href="' + css + '">')
    .replace(scriptTag, (_, file) => file === './react-ui.bundle.js' ? '<script defer src="' + app + '"></script>' : '')
    .replace(/^[ \t]+\r?\n/gm, '');
  replaceFile(index, html);
  // Prune only unmodified assets from our previous document; neighbouring files belong to the user.
  const oldAssets = previous?.matchAll(/"\.\/assets\/((?:app|site|worker)-([a-f0-9]{16})\.(?:js|css))"/g) ?? [];
  for (const [, file, digest] of oldAssets) {
    if (html.includes('"./assets/' + file + '"')) continue;
    const filename = path.join(assets, file);
    if (fs.existsSync(filename) && fs.lstatSync(filename).isFile() && hash(fs.readFileSync(filename)) === digest) {
      fs.unlinkSync(filename);
    }
  }
  console.log('静态站点已生成：' + dist);
}

function buildOffline(target) {
  const destination = path.resolve(target);
  const relative = path.relative(dist, destination);
  if (destination === path.join(root, 'index.html') || (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))) {
    throw Error('单文件输出请选择源入口和 dist 目录之外的 HTML 路径。');
  }
  const html = template.replace(stylesheetTag, (_, file) =>
    '<style>\n' + fs.readFileSync(path.join(root, file), 'utf8') + '\n</style>')
    .replace(scriptTag, (_, file, attrs) => '<script' + attrs + '>\n' +
      fs.readFileSync(path.join(root, file), 'utf8').replace(/<\/script/gi, '<\\/script') + '\n</script>');
  replaceFile(destination, html);
  console.log('离线单文件已生成：' + destination);
}

buildSite();
replaceFile(path.join(root, 'oem-engine.bundle.js'), files['oem-engine.bundle.js']);
replaceFile(path.join(root, 'react-ui.bundle.js'), licenses + files['react-ui.bundle.js']);
if (process.argv[2]) buildOffline(process.argv[2]);
