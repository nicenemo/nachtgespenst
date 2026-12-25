import js from '@eslint/js';
import globals from 'globals';

/**
 * @typedef {import('estree').Function} Fn
 * @typedef {import('estree').SimpleCallExpression} Call
 * @typedef {import('eslint').SourceCode} SourceCode
 */

/**
 * The call that is the whole body of a function, and whether its result is returned; null when the body is more than one call.
 * @param {Fn} fn
 * @returns {{ call: Call, returned: boolean } | null}
 */
function onlyCall(fn) {
  if (fn.async || fn.generator) return null;
  if (fn.body.type !== 'BlockStatement') return fn.body.type === 'CallExpression' ? { call: fn.body, returned: true } : null;
  const [first, ...more] = fn.body.body;
  if (!first || more.length > 0) return null;
  const returned = first.type === 'ReturnStatement';
  const call = first.type === 'ReturnStatement' ? first.argument : first.type === 'ExpressionStatement' ? first.expression : null;
  return call?.type === 'CallExpression' ? { call, returned } : null;
}

/**
 * The arguments of the call are the parameters of the function: all of them, in the same order, and nothing else.
 * @param {Fn} fn
 * @param {Call} call
 */
const passesItsParameters = (fn, call) => fn.params.length === call.arguments.length && fn.params.every((param, i) => {
  const argument = call.arguments[i];
  return param.type === 'Identifier' && argument?.type === 'Identifier' && argument.name === param.name;
});

/**
 * A JSDoc cast (a type comment before a value in parentheses): giving the value another type is work, so the function stays.
 * @param {import('estree').Node} node
 * @param {SourceCode} sourceCode
 */
function isCast(node, sourceCode) {
  const before = sourceCode.getTokenBefore(node);
  return before !== null && before.value === '(' && sourceCode.getCommentsBefore(before).some((comment) => comment.value.includes('@type'));
}

/**
 * The function that a variable always holds; null when it is imported, can change or is something else.
 * @param {import('eslint').Scope.Variable} variable
 * @returns {Fn | null}
 */
function functionOf(variable) {
  const [def] = variable.defs;
  if (def?.type === 'FunctionName') return def.node;
  const init = def?.type === 'Variable' && def.parent.kind === 'const' ? def.node.init : null;
  return init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression' ? init : null;
}

/**
 * The target can take the place of a function that is handed on: it exists already, takes no more arguments and gives back the same.
 * @param {Fn | null} target
 * @param {Fn} fn
 * @param {boolean} returned whether the function returns the result of its call
 * @param {SourceCode} sourceCode
 */
function canTakeItsPlace(target, fn, returned, sourceCode) {
  if (!target || target.async || target.generator || target.params.length > fn.params.length || target.params.some((param) => param.type === 'RestElement')) return false;
  if (target.type !== 'FunctionDeclaration' && (target.range?.[1] ?? 0) > (fn.range?.[0] ?? 0)) return false;
  const text = sourceCode.getText(target.body);
  return !/\b(arguments|this)\b/.test(text) && (returned || (target.body.type === 'BlockStatement' && !/\breturn\b\s*[^\s;}]/.test(text)));
}

/**
 * No function that only passes a call on: `const a = (x) => f(x)` gives one thing two names. Kept: a function that binds a value, casts a type or asks an
 * object (`() => talk.length()`), one for a function of the platform or for a variable that can change, and one that is handed on and drops arguments on purpose
 * (`map((x) => f(x))` gives `f` one argument and not three), unless leaving it out changes nothing.
 * @type {import('eslint').Rule.RuleModule}
 */
export const noForwarder = {
  meta: { type: 'suggestion', schema: [], messages: { forwarder: "This function only calls '{{name}}' with its own parameters: use '{{name}}' itself." } },
  create(context) {
    const { sourceCode } = context;
    /** @param {Fn & import('eslint').Rule.NodeParentExtension} fn */
    function check(fn) {
      const only = onlyCall(fn);
      if (!only || only.call.optional || only.call.callee.type !== 'Identifier' || !passesItsParameters(fn, only.call)) return;
      if ([only.call, ...only.call.arguments].some((node) => isCast(node, sourceCode))) return;
      const { callee } = only.call;
      const { name } = callee;
      const reference = sourceCode.getScope(only.call).references.find((r) => r.identifier === callee);
      const variable = reference?.resolved;
      if (!variable?.defs[0] || variable.defs[0].type === 'Parameter' || variable.references.some((r) => r.isWrite() && !r.init)) return;
      const named = fn.type === 'FunctionDeclaration' || fn.parent.type === 'VariableDeclarator';
      if (named || canTakeItsPlace(functionOf(variable), fn, only.returned, sourceCode)) context.report({ node: fn, messageId: 'forwarder', data: { name } });
    }
    return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
  },
};

export default [
  { ignores: ['node_modules/', 'dist/'] },
  js.configs.recommended,
  {
    plugins: { site: { rules: { 'no-forwarder': noForwarder } } },
    rules: {
      'site/no-forwarder': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
      curly: ['error', 'multi-line'],
      'no-shadow': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-implicit-globals': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-console': 'error',
    },
  },
  { files: ['src/**/*.js'], languageOptions: { sourceType: 'module', globals: { ...globals.browser } } },
  { files: ['menu.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser } } },
  {
    // keymap.js is generated data: top-level variables are the globals that the page script reads
    files: ['keymap.js', 'shellhelp.js', 'shellhelp-full.js', 'slides.js'],
    languageOptions: { sourceType: 'script' },
    rules: { 'no-var': 'off', 'no-unused-vars': 'off', 'no-implicit-globals': 'off' },
  },
  { files: ['test/**/*.js', 'scripts/**/*.mjs', 'eslint.config.js'], languageOptions: { sourceType: 'module', globals: { ...globals.node } }, rules: { 'no-console': 'off' } },
];
