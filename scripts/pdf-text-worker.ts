import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

// PDF.js normally folds in-flow spaces into one TextItem, losing internal positions.
// Let its existing separate-whitespace path flush the previous word and start the
// next at the actual PDF text matrix. Keep getTextContent() for analysis unchanged.
export async function pdfTextWorker() {
    const source = await readFile(require.resolve('pdfjs-dist/build/pdf.worker.mjs'), 'utf8')
    const inFlow =
        'textOrientation * textContentItem.spaceInFlowMin <= width && width <= textOrientation * textContentItem.spaceInFlowMax'
    const start = 'function addFakeSpaces(width, transf, textOrientation) {'
    const anchor = `${start}\n      if (${inFlow}) {`
    if (!source.includes('pdfjsVersion = 6.5.438') || source.split(anchor).length !== 2) {
        throw new Error('Review PDF.js text-layer word positioning before upgrading pdfjs-dist.')
    }
    return source
        .replace(
            anchor,
            `// XGloss: keep horizontal Latin word positions for TextLayerBuilder.
    let xglossWordBreaks = 0;
    ${start}
      const inFlow = ${inFlow};
      const splitWord = inFlow && includeMarkedContent && disableNormalization &&
        !textContentItem.vertical && textOrientation > 0 && xglossWordBreaks < 2000 &&
        /[a-z0-9]/i.test(textContentItem.str.slice(0, 8).join(""));
      if (splitWord) xglossWordBreaks++;
      if (inFlow && !splitWord) {`,
        )
        .replace('//# sourceMappingURL=pdf.worker.mjs.map', '')
}
