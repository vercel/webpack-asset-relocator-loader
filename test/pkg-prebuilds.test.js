const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const webpack = require("webpack");
const relocateLoader = require("../");

jest.setTimeout(20000);

let root, project, consumer, output;

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "relocate-pkg-prebuilds-"));
  project = path.join(root, "project");
  consumer = path.join(project, "node_modules", "consumer");
  output = path.join(root, "output");
  write(path.join(project, "input.js"), 'console.log(JSON.stringify(require("consumer")));');
  write(path.join(consumer, "index.js"),
    'module.exports = require("pkg-prebuilds/bindings")(__dirname, { name: process.argv[2] });');
  // Simulate the helper's relative, runtime-selected native paths with inert
  // files so executing the bundle doesn't require any native addon.
  write(path.join(project, "node_modules", "pkg-prebuilds", "package.json"),
    '{"name":"pkg-prebuilds","main":"bindings.js"}');
  write(path.join(project, "node_modules", "pkg-prebuilds", "bindings.js"), `
    const fs = require("fs");
    const path = require("path");
    module.exports = (base, { name }) => {
      const candidates = [
        path.join(base, "build", "Debug", name + ".node"),
        path.join(base, "build", "Release", name + ".node"),
        path.join(base, "prebuilds", name + "-" + process.platform + "-" + process.arch, "node-napi-v4.node")
      ];
      const selected = candidates.find(file => fs.existsSync(file));
      if (!selected) throw new Error("Missing binding");
      return [fs.readFileSync(selected, "utf8"), fs.readFileSync(path.join(path.dirname(selected), "sidecar.txt"), "utf8")];
    };
  `);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function nativeFiles() {
  const first = `first-${process.platform}-${process.arch}`;
  const second = `second-${process.platform}-${process.arch}`;
  write(path.join(consumer, "build/Debug/first.node"), "debug");
  write(path.join(consumer, "build/Debug/sidecar.txt"), "debug-sidecar");
  write(path.join(consumer, "build/Release/first.node"), "release");
  write(path.join(consumer, "build/Release/sidecar.txt"), "release-sidecar");
  write(path.join(consumer, "prebuilds", first, "node-napi-v4.node"), "first-prebuild");
  write(path.join(consumer, "prebuilds", first, "sidecar.txt"), "first-sidecar");
  write(path.join(consumer, "prebuilds", second, "node-napi-v4.node"), "second-prebuild");
  write(path.join(consumer, "prebuilds", second, "sidecar.txt"), "second-sidecar");
  write(path.join(consumer, "prebuilds/unrelated/ignored.txt"), "unrelated");
  write(path.join(consumer, "build/other/ignored.txt"), "unrelated");
  write(path.join(consumer, "ignored.txt"), "unrelated");
  return { first, second };
}

async function build(options = {}) {
  const compiler = webpack({
    mode: "production",
    target: "node14",
    entry: path.join(project, "input.js"),
    optimization: { nodeEnv: false, minimize: false },
    output: { path: output, filename: "index.js", libraryTarget: "commonjs2" },
    module: {
      rules: [{
        test: /\.(js|node)$/,
        parser: { amd: false },
        use: [{ loader: path.join(__dirname, ".."), options: {
          filterAssetBase: project,
          outputAssetBase: "assets",
          existingAssetNames: ["consumer"],
          wrapperCompatibility: true,
          ...options
        } }]
      }]
    },
    plugins: [{
      apply(compiler) {
        compiler.hooks.compilation.tap("relocate-loader", compilation =>
          relocateLoader.initAssetCache(compilation, "assets"));
      }
    }]
  });
  const stats = await new Promise((resolve, reject) =>
    compiler.run((err, stats) => err ? reject(err) : resolve(stats)));
  await new Promise(resolve => compiler.close(resolve));
  if (stats.hasErrors()) throw new Error(stats.toString());
  return stats;
}

function run(name) {
  return JSON.parse(execFileSync(process.execPath, [path.join(output, "index.js"), name],
    { cwd: output, encoding: "utf8" }));
}

it("preserves the runtime lookup, relative sidecars, metadata and directory collisions", async () => {
  const { first, second } = nativeFiles();
  const hasSymlink = process.platform !== "win32";
  if (hasSymlink)
    fs.symlinkSync("sidecar.txt", path.join(consumer, "prebuilds", first, "sidecar-link.txt"));
  const stats = await build();
  const files = [
    "build/Debug/first.node", "build/Debug/sidecar.txt",
    "build/Release/first.node", "build/Release/sidecar.txt",
    `prebuilds/${first}/node-napi-v4.node`, `prebuilds/${first}/sidecar.txt`,
    `prebuilds/${second}/node-napi-v4.node`, `prebuilds/${second}/sidecar.txt`
  ];
  const names = files.map(file => `assets/consumer1/${file}`);
  expect(Object.keys(stats.compilation.assets).sort()).toEqual(["index.js", ...names].sort());
  for (let i = 0; i < files.length; i++) {
    const source = path.join(consumer, files[i]);
    expect(fs.readFileSync(path.join(output, names[i]))).toEqual(fs.readFileSync(source));
    const meta = relocateLoader.getAssetMeta(names[i], stats.compilation);
    expect(path.normalize(meta.path)).toBe(source);
    expect(meta.permissions).toBe(fs.statSync(source).mode);
  }
  if (hasSymlink)
    expect(relocateLoader.getSymlinks(stats.compilation)[`assets/consumer1/prebuilds/${first}/sidecar-link.txt`]).toBe("sidecar.txt");
  fs.renameSync(project, path.join(root, "source-hidden"));
  expect(run("first")).toEqual(["debug", "debug-sidecar"]);
  expect(run("second")).toEqual(["second-prebuild", "second-sidecar"]);
  fs.unlinkSync(path.join(output, "assets/consumer1/build/Debug/first.node"));
  expect(run("first")).toEqual(["release", "release-sidecar"]);
  fs.unlinkSync(path.join(output, "assets/consumer1/build/Release/first.node"));
  expect(run("first")).toEqual(["first-prebuild", "first-sidecar"]);
});

it("honors customEmit exclusions without changing the runtime fallback", async () => {
  nativeFiles();
  const skipped = path.join(consumer, "build", "Debug", "first.node");
  const stats = await build({ customEmit: file => file === skipped ? false : undefined });
  expect(Object.keys(stats.compilation.assets)).not.toContain("assets/consumer1/build/Debug/first.node");
  fs.renameSync(project, path.join(root, "source-hidden"));
  expect(run("first")).toEqual(["release", "release-sidecar"]);
});

it("honors an explicit replacement for the root of a runtime lookup", async () => {
  nativeFiles();
  write(path.join(consumer, "index.js"),
    'module.exports = require("pkg-prebuilds")(__dirname, { name: process.argv[2] });');
  const manual = path.join(output, "manual");
  const stats = await build({ customEmit: file => file === consumer ? JSON.stringify(manual) : undefined });
  expect(Object.keys(stats.compilation.assets)).toEqual(["index.js"]);
  write(path.join(manual, "build/Release/first.node"), "manual");
  write(path.join(manual, "build/Release/sidecar.txt"), "manual-sidecar");
  fs.renameSync(project, path.join(root, "source-hidden"));
  expect(run("first")).toEqual(["manual", "manual-sidecar"]);
});

it("leaves an unsupported individual replacement or dynamic root to the runtime", async () => {
  nativeFiles();
  const selected = path.join(consumer, "build", "Debug", "first.node");
  let stats = await build({ customEmit: file => file === selected ? '"custom-file"' : undefined });
  expect(Object.keys(stats.compilation.assets)).toEqual(["index.js"]);
  write(path.join(consumer, "index.js"),
    'module.exports = require("pkg-prebuilds/bindings.js")(process.argv[3], { name: process.argv[2] });');
  stats = await build();
  expect(Object.keys(stats.compilation.assets)).toEqual(["index.js"]);
});

it("relocates only native files when the lookup starts at the entry directory", async () => {
  write(path.join(project, "input.js"),
    'console.log(JSON.stringify(require("pkg-prebuilds/bindings.js")(__dirname, { name: process.argv[2] })));');
  write(path.join(project, "build/Debug/first.node"), "entry-debug");
  write(path.join(project, "build/Debug/sidecar.txt"), "entry-sidecar");
  write(path.join(project, "unrelated.txt"), "not a native file");
  const stats = await build({ emitDirnameAll: false, emitFilterAssetBaseAll: false });
  expect(Object.keys(stats.compilation.assets).sort()).toEqual([
    "assets/project/build/Debug/first.node", "assets/project/build/Debug/sidecar.txt", "index.js"
  ]);
  fs.renameSync(project, path.join(root, "source-hidden"));
  expect(run("first")).toEqual(["entry-debug", "entry-sidecar"]);
});

it("does not emit a rejected or missing native directory, or paths outside the filter base", async () => {
  nativeFiles();
  let stats = await build({ customEmit: file => file === consumer ? false : undefined });
  expect(Object.keys(stats.compilation.assets)).toEqual(["index.js"]);
  fs.rmSync(path.join(consumer, "build"), { recursive: true });
  fs.rmSync(path.join(consumer, "prebuilds"), { recursive: true });
  stats = await build();
  expect(Object.keys(stats.compilation.assets)).toEqual(["index.js"]);
  write(path.join(project, "input.js"),
    'require("pkg-prebuilds")(__dirname, { name: process.argv[2] });');
  write(path.join(project, "build/Debug/first.node"), "outside-filter");
  stats = await build({ filterAssetBase: path.join(project, "allowed") });
  expect(Object.keys(stats.compilation.assets)).toEqual(["index.js"]);
});
