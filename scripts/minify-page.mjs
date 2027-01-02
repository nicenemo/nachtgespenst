// A page without its comments and with one space where several stood; its text and its elements stay the same (test/minify-page.test.js).
import { minify } from '@swc/html';

/** @param {string} html */
export async function minifyPage(html) {
  const { code, errors } = await minify(html, {
    collapseWhitespaces: 'conservative',
    removeComments: true,
    minifyCss: true,
    minifyJs: true,
    // The attributes stay as they were written.
    normalizeAttributes: false,
    sortSpaceSeparatedAttributeValues: false,
    removeRedundantAttributes: 'none',
    removeEmptyAttributes: false,
  });
  if (errors && errors.length > 0) throw new Error(`the page is no good HTML: ${errors[0]?.message}`);
  return code;
}
