// The data that keymap.js defines as globals: generated from include/Keymap.h and include/LedColors.h by scripts/dump_keymap.sh.
declare var NG_KEYMAP: import('./keylog.js').Layer[] | undefined;
declare var NG_CHARNAMES: Record<number, string> | undefined;
declare var NG_LOCKKEYS: import('./keylog.js').Binding[] | undefined;
declare var NG_SHELLHELP: import('./shell.js').Help[] | undefined;
declare var NG_SHELLHELP_FULL: import('./shell.js').Help[] | undefined;
declare var NG_SLIDES: import('./talk.js').Slide[] | undefined;
declare var NG_LOCKCOLORS: number[][] | undefined;
declare var NG_LEDS: Array<[number, number, number, string, string, number]> | undefined;
declare var NG_PAGECOLORS: string[] | undefined;

declare module 'jsdom';
declare module 'html-minifier-terser';
