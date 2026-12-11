import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const PORTAL_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SRC_ROOT = path.join(PORTAL_ROOT, 'src');

const STUBS = {
  'binro-test:next/navigation': [
    'export function redirect(target) { throw new Error("NEXT_REDIRECT:" + target); }',
    'export function notFound() { throw new Error("NEXT_NOT_FOUND"); }',
  ].join('\n'),
  'binro-test:next/headers': [
    'export async function cookies() { return { getAll() { return []; }, set() {} }; }',
    'export async function headers() { return new Headers(); }',
  ].join('\n'),
  'binro-test:next/cache': [
    'export const revalidatedPaths = [];',
    'export function revalidatePath(target) { revalidatedPaths.push(target); }',
  ].join('\n'),
};

function resolveFileCandidate(basePath) {
  const extensions = ['', '.ts', '.tsx', '.mts', '.js', '.mjs'];
  for (const ext of extensions) {
    const candidate = `${basePath}${ext}`;
    if (existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  const indexExtensions = ['/index.ts', '/index.tsx', '/index.js'];
  for (const suffix of indexExtensions) {
    const candidate = `${basePath}${suffix}`;
    if (existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (
    specifier === 'next/navigation' ||
    specifier === 'next/headers' ||
    specifier === 'next/cache'
  ) {
    return {
      url: `binro-test:${specifier}`,
      shortCircuit: true,
    };
  }

  if (specifier.startsWith('@/')) {
    const targetBase = path.join(SRC_ROOT, specifier.slice(2));
    const resolved = resolveFileCandidate(targetBase);
    if (resolved) {
      return { url: resolved, shortCircuit: true };
    }
  }

  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL?.startsWith('file://') &&
    !context.parentURL.includes('/node_modules/')
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const targetBase = path.resolve(parentDir, specifier);
    if (targetBase.startsWith(PORTAL_ROOT)) {
      const resolved = resolveFileCandidate(targetBase);
      if (resolved) {
        return { url: resolved, shortCircuit: true };
      }
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url in STUBS) {
    return {
      format: 'module',
      shortCircuit: true,
      source: STUBS[url],
    };
  }

  if (
    url.startsWith('file://') &&
    !url.includes('/node_modules/') &&
    (url.endsWith('.ts') || url.endsWith('.tsx') || url.endsWith('.mts'))
  ) {
    const filePath = fileURLToPath(url);
    const sourceText = await readFile(filePath, 'utf8');
    const transpiled = ts.transpileModule(sourceText, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
        isolatedModules: true,
      },
    });

    return {
      format: 'module',
      shortCircuit: true,
      source: transpiled.outputText,
    };
  }

  return nextLoad(url, context);
}
