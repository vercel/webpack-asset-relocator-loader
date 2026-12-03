const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const webpack = require('webpack');
const loader = require('../');

it('keeps etcd3 schema imports together without relocating unrelated schema directories', async () => {
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'etcd3-schema-'));
  const src = path.join(temp, 'src');
  const out = path.join(temp, 'out');
  try {
    for (const name of ['etcd3', 'other']) {
      const pkg = path.join(src, 'node_modules', name);
      fs.mkdirSync(path.join(pkg, 'proto'), { recursive: true });
      fs.writeFileSync(path.join(pkg, 'index.js'), 'module.exports = `${__dirname}/proto/rpc.proto`;');
      fs.writeFileSync(path.join(pkg, 'proto', 'rpc.proto'), name);
      fs.writeFileSync(path.join(pkg, 'proto', `${name}.proto`), name);
    }
    fs.writeFileSync(path.join(src, 'index.js'), `
      const fs = require('fs'), path = require('path');
      const schema = require('etcd3');
      console.log(fs.readFileSync(schema, 'utf8'),
        fs.readFileSync(path.join(path.dirname(schema), 'etcd3.proto'), 'utf8'),
        fs.readFileSync(require('other'), 'utf8'));
    `);
    const compiler = webpack({
      mode: 'production', target: 'node', entry: path.join(src, 'index.js'),
      output: { path: out, filename: 'index.js' },
      module: { rules: [{ test: /\.js$/, use: [{
        loader: require.resolve('../'), options: { filterAssetBase: src, existingAssetNames: ['proto'] }
      }] }] },
      plugins: [{ apply (compiler) {
        compiler.hooks.compilation.tap('relocate-loader', compilation => loader.initAssetCache(compilation));
      } }]
    });
    const stats = await new Promise((resolve, reject) => {
      compiler.run((err, stats) => err ? reject(err) : resolve(stats));
    });
    expect(stats.hasErrors()).toBe(false);
    expect(Object.keys(stats.compilation.assets).some(name => name.endsWith('other.proto'))).toBe(false);
    fs.renameSync(src, path.join(temp, 'hidden'));
    expect(execFileSync(process.execPath, [path.join(out, 'index.js')], {encoding: 'utf8'}).trim())
      .toBe('etcd3 etcd3 other');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
