const pdfParse = require('pdf-parse');

const MAX_PDF_BYTES = 10 * 1024 * 1024;

class PdfProcessingError extends Error {
  constructor(message, statusCode = 422) {
    super(message);
    this.name = 'PdfProcessingError';
    this.statusCode = statusCode;
  }
}

async function parsePdfBuffer(buffer, parser = pdfParse) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) {
    throw new PdfProcessingError('The PDF file is empty or invalid');
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw new PdfProcessingError('PDF upload is larger than 10 MB', 413);
  }
  if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new PdfProcessingError('The uploaded file is not a valid PDF');
  }

  let result;
  try {
    result = await parser(buffer, { max: 50 });
  } catch {
    throw new PdfProcessingError('The PDF could not be read. Export it again and retry.');
  }

  const text = String(result?.text || '').replace(/\u0000/g, '').trim();
  return { text: text.slice(0, 100001), pages: Number(result?.numpages) || 0 };
}

async function downloadAndParsePdf(fileUrl, options = {}) {
  let parsedUrl;
  try {
    parsedUrl = new URL(String(fileUrl || ''));
  } catch {
    throw new PdfProcessingError('The PDF download URL is invalid', 400);
  }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
    throw new PdfProcessingError('Only a secure signed HTTPS PDF URL is accepted', 400);
  }

  const fetchImpl = options.fetchImpl || fetch;
  let response;
  try {
    response = await fetchImpl(parsedUrl.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(options.timeoutMs || 25000),
    });
  } catch {
    throw new PdfProcessingError('The private PDF could not be downloaded from storage. Retry processing.', 503);
  }

  if (!response.ok) {
    throw new PdfProcessingError('The private PDF could not be downloaded from storage. Retry processing.', 503);
  }

  const contentType = String(response.headers?.get('content-type') || '')
    .split(';', 1)[0].trim().toLowerCase();
  if (contentType && !['application/pdf', 'application/octet-stream'].includes(contentType)) {
    throw new PdfProcessingError('The stored object is not a PDF document');
  }

  const contentLength = Number(response.headers?.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_PDF_BYTES) {
    throw new PdfProcessingError('PDF upload is larger than 10 MB', 413);
  }

  let buffer;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        total += item.value.byteLength;
        if (total > MAX_PDF_BYTES) {
          await reader.cancel().catch(() => {});
          throw new PdfProcessingError('PDF upload is larger than 10 MB', 413);
        }
        chunks.push(Buffer.from(item.value));
      }
    } catch (error) {
      if (error instanceof PdfProcessingError) throw error;
      throw new PdfProcessingError('The private PDF download was interrupted. Retry processing.', 503);
    }
    buffer = Buffer.concat(chunks, total);
  } else {
    const raw = await response.arrayBuffer();
    if (raw.byteLength > MAX_PDF_BYTES) {
      throw new PdfProcessingError('PDF upload is larger than 10 MB', 413);
    }
    buffer = Buffer.from(raw);
  }

  return parsePdfBuffer(buffer, options.parser || pdfParse);
}

module.exports = { MAX_PDF_BYTES, PdfProcessingError, parsePdfBuffer, downloadAndParsePdf };
