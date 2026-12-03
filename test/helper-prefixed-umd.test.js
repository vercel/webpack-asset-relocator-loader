const fs = require('fs');
const acorn = require('acorn');
const MagicString = require('magic-string');
const handleWrappers = require('../src/utils/wrappers');

const wrapper = fs.readFileSync(`${__dirname}/unit/jsonc-parse-wrapper/input.js`, 'utf8');
const helper = 'var __assign = (this && this.__assign) || function () { return Object.assign.apply(this, arguments); };\n';

function transform(code) {
  const output = new MagicString(code);
  handleWrappers(acorn.parse(code, { ecmaVersion: 2020 }), {}, output);
  return output.toString();
}

it('recognizes the same UMD factory after a TypeScript helper, keeping the helper intact', () => {
  const withoutHelper = transform(wrapper);
  expect(withoutHelper).not.toBe(wrapper);
  expect(transform(helper + wrapper)).toBe(helper + withoutHelper);
});

it('leaves unrelated top-level declarations and non-UMD calls untouched', () => {
  const withLocalRequire = 'var require = customRequire;\n' + wrapper;
  expect(transform(withLocalRequire)).toBe(withLocalRequire);
  const notUmd = helper + '(function (factory) { factory(customRequire, {}); })(function (require, exports) { require("./dep"); });';
  expect(transform(notUmd)).toBe(notUmd);
});
