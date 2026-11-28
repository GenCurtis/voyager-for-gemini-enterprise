import { execFileSync } from 'node:child_process';
import { Script } from 'node:vm';
import ts from 'typescript';

// The upstream v2.2.1 commit is in the shared history, even in forks without its tag.
const RELEASE_COMMIT = '6acb7b684a3e3eebfc24f0cea737d7627232d87a';

export function loadVoyager221Module(path: string, imports: Record<string, unknown>): unknown {
  let source: string;
  try {
    source = execFileSync('git', ['show', `${RELEASE_COMMIT}:${path}`], { encoding: 'utf8' });
  } catch (cause) {
    throw new Error(
      `Cannot read Voyager v2.2.1:${path} from ${RELEASE_COMMIT}. Use a checkout with full Git history.`,
      { cause },
    );
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Script(outputText, { filename: `v2.2.1:${path}` }).runInNewContext({
    module,
    exports: module.exports,
    require: (id: string) => {
      if (!Object.hasOwn(imports, id)) throw new Error(`Unprovided release dependency: ${id}`);
      return imports[id];
    },
  });
  return module.exports;
}
