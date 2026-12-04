const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const webpack = require('webpack');
const loader = require('../');

it('preserves conditional asset selections after relocation', async () => {
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'conditional-assets-'));
  const source = path.join(temp, 'source');
  const output = path.join(temp, 'output');
  try {
    fs.mkdirSync(path.join(source, 'covers'), { recursive: true });
    fs.mkdirSync(path.join(source, 'data'));
    fs.writeFileSync(path.join(source, 'data/sibling.txt'), 'sibling');
    fs.writeFileSync(path.join(source, 'data/equal.txt'), 'equal');
    fs.copyFileSync(path.join(__dirname, 'conditional-assets/input.js'), path.join(source, 'input.js'));
    fs.writeFileSync(path.join(source, 'covers/book.txt'), 'book');
    fs.writeFileSync(path.join(source, 'fallback.txt'), 'fallback');
    const run = (entry, key) => execFileSync(process.execPath, [entry, key], { encoding: 'utf8' });
    const keys = ['book', 'missing'];
    const expected = keys.map(key => run(path.join(source, 'input.js'), key));
    const compiler = webpack({
      mode: 'production', target: 'node', entry: path.join(source, 'input.js'),
      output: { path: output, filename: 'index.js' },
      module: { rules: [{ test: /\.js$/, use: [{
        loader: require.resolve('../'), options: { filterAssetBase: source }
      }] }] },
      plugins: [{ apply(compiler) {
        compiler.hooks.compilation.tap('relocate-loader', compilation => loader.initAssetCache(compilation));
      } }]
    });
    const stats = await new Promise((resolve, reject) => {
      compiler.run((error, result) => error ? reject(error) : resolve(result));
    });
    expect(stats.hasErrors()).toBe(false);
    fs.renameSync(source, path.join(temp, 'hidden'));
    expect(keys.map(key => run(path.join(output, 'index.js'), key))).toEqual(expected);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
