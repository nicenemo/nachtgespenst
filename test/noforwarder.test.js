import { test } from 'node:test';
import { RuleTester } from 'eslint';
import { noForwarder } from '../eslint.config.js';

RuleTester.describe = (_name, run) => run();
RuleTester.it = test;

const errors = [{ messageId: 'forwarder' }];

new RuleTester().run('no-forwarder', noForwarder, {
  valid: [
    { name: 'binds a value', code: 'function f(a, b) { return a + b; } const g = (a) => f(a, 1);' },
    { name: 'changes the order', code: 'function f(a, b) { return a - b; } const g = (a, b) => f(b, a);' },
    { name: 'asks an object', code: 'const talk = { length() { return 1; } }; const g = () => talk.length();' },
    { name: 'a function of the platform', code: 'const g = (a) => parseInt(a);' },
    { name: 'a variable that can change', code: 'let f = (a) => a; f = (a) => -a; const g = (a) => f(a);' },
    { name: 'drops arguments on purpose', code: 'function f(a, i = 0) { return a + i; } [1].map((a) => f(a));' },
    { name: 'drops arguments of an imported function', code: "import { f } from './f.js'; [1].map((a) => f(a));" },
    { name: 'drops the result', code: 'function f(a) { return a > 1; } [1].forEach((a) => { f(a); });' },
    { name: 'calls a function that is made later', code: 'run(() => f()); const f = () => 1;' },
    { name: 'casts the result', code: 'function f(a) { return a; } const g = (a) => /** @type {number} */ (f(a));' },
    { name: 'casts the argument', code: 'function f(a) { return a; } [1].map((a) => f(/** @type {number} */ (a)));' },
    { name: 'does more than the call', code: 'function f(a) { return a; } function g(a) { f(a); return a; }' },
  ],
  invalid: [
    { name: 'a declaration', code: 'function f(a) { return a; } function g(a) { return f(a); }', errors },
    { name: 'an arrow function in a constant', code: 'function f(a) { return a; } const g = (a) => f(a);', errors },
    { name: 'without a result', code: 'function f(a) { a.x = 1; } function g(a) { f(a); }', errors },
    { name: 'of an imported function', code: "import { f } from './f.js'; const g = (a) => f(a);", errors },
    { name: 'handed on for nothing', code: 'function f(a) { return a; } [1].map((a) => f(a));', errors },
    { name: 'handed on without parameters', code: 'const f = () => { run(1); }; button.onclick = () => f();', errors },
  ],
});
