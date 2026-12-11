import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const result = await build({
  stdin: { contents: `export { Artwork } from "./components/primitives";`, resolveDir: src, loader: "tsx" }, bundle: true, platform: "node", format: "esm", write: false, jsx: "automatic",
  plugins: [{ name: "component-hooks", setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: "hooks", namespace: "test" }));
    b.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({ path: "jsx", namespace: "test" }));
    b.onResolve({ filter: /^lucide-react$/ }, () => ({ path: "icons", namespace: "test" }));
    b.onLoad({ filter: /^jsx$/, namespace: "test" }, () => ({ contents: "export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx;" }));
    b.onLoad({ filter: /^icons$/, namespace: "test" }, () => ({ contents: "export const AlertTriangle = 'icon', ChevronLeft = 'icon', ChevronRight = 'icon', Music2 = 'icon', Pause = 'icon', Play = 'icon', Split = 'icon', X = 'icon';" }));
    b.onLoad({ filter: /^hooks$/, namespace: "test" }, () => ({ contents: `
      export const useState = (initial) => globalThis.__hooks.state(initial);
      export const useEffect = (fn, deps) => globalThis.__hooks.effect(fn, deps);
      export const useCallback = (fn) => fn; export const useRef = () => ({});
    ` }));
    b.onLoad({ filter: /[\\/]src[\\/]stores[\\/]player\.ts$/ }, () => ({ contents: "export const useBranchChosen = () => null;" }));
    b.onLoad({ filter: /[\\/]src[\\/]stores[\\/]ui\.ts$/ }, () => ({ contents: "export const useUI = () => null;" }));
  } }],
});
const { Artwork } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);

test("a failed cover tries the next real source, then a placeholder, and resets for another song", () => {
  const states = []; const effects = []; let cursor = 0; const pending = [];
  globalThis.__hooks = {
    state(initial) { const i = cursor++; if (!(i in states)) states[i] = typeof initial === "function" ? initial() : initial; return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }]; },
    effect(fn, deps) { const i = cursor++; if (JSON.stringify(effects[i]) !== JSON.stringify(deps)) { effects[i] = deps; pending.push(fn); } },
  };
  const render = (props) => { cursor = 0; const image = Artwork(props); for (const fn of pending.splice(0)) fn(); return image; };
  const props = { src: "localart://old.jpg", fallbacks: ["jfart://current/cover", "jfart://current/cover"] };
  let node = render(props);
  assert.equal(node.props.src, props.src);
  node.props.onError(); node = render(props);
  assert.equal(node.props.src, "jfart://current/cover");
  node.props.onError(); node = render(props);
  assert.equal(node.type, "div");
  node = render({ src: "localart://next.jpg" });
  assert.equal(node.props.src, "localart://next.jpg");
  delete globalThis.__hooks;
});
