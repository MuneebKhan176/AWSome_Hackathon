const test = require('node:test');
const assert = require('node:assert/strict');
const { downloadAndParsePdf, parsePdfBuffer, MAX_PDF_BYTES } = require('../pdf');

const pdfBytes = Buffer.from('%PDF-1.7\nvalid fixture bytes');

test('parses a valid PDF buffer and returns bounded text metadata', async () => {
  const result = await parsePdfBuffer(pdfBytes, async (_buffer, options) => {
    assert.equal(options.max, 50);
    return { text: '  Organization returns policy  ', numpages: 2 };
  });
  assert.deepEqual(result, { text: 'Organization returns policy', pages: 2 });
});

test('rejects non-PDF bytes before invoking the parser', async () => {
  await assert.rejects(
    parsePdfBuffer(Buffer.from('not a pdf'), async () => { throw new Error('should not run'); }),
    /not a valid PDF/
  );
});

test('rejects a PDF larger than the configured limit', async () => {
  const oversized = Buffer.alloc(MAX_PDF_BYTES + 1);
  oversized.write('%PDF-');
  await assert.rejects(parsePdfBuffer(oversized), /larger than 10 MB/);
});

test('downloads a signed HTTPS PDF with a bounded stream before parsing', async () => {
  let fetchedUrl = '';
  const result = await downloadAndParsePdf('https://private-bucket.s3.ap-southeast-2.amazonaws.com/object?signature=test', {
    fetchImpl: async (url) => {
      fetchedUrl = url;
      return new Response(pdfBytes, {
        status: 200,
        headers: { 'content-type': 'application/pdf', 'content-length': String(pdfBytes.length) },
      });
    },
    parser: async (buffer) => {
      assert.deepEqual(buffer, pdfBytes);
      return { text: 'Downloaded policy text with sufficient content', numpages: 1 };
    },
  });
  assert.match(fetchedUrl, /^https:\/\//);
  assert.equal(result.pages, 1);
  assert.match(result.text, /Downloaded policy text/);
});

test('rejects insecure URLs without making a network request', async () => {
  let called = false;
  await assert.rejects(
    downloadAndParsePdf('http://127.0.0.1/private', { fetchImpl: async () => { called = true; } }),
    /secure signed HTTPS/
  );
  assert.equal(called, false);
});

test('rejects a wrong content type and an oversized Content-Length', async () => {
  await assert.rejects(downloadAndParsePdf('https://s3.example.test/a.pdf', {
    fetchImpl: async () => new Response('bad', { status: 200, headers: { 'content-type': 'text/html' } }),
  }), /not a PDF/);

  await assert.rejects(downloadAndParsePdf('https://s3.example.test/a.pdf', {
    fetchImpl: async () => new Response(null, {
      status: 200,
      headers: { 'content-type': 'application/pdf', 'content-length': String(MAX_PDF_BYTES + 1) },
    }),
  }), /larger than 10 MB/);
});
