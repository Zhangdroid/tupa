// Embed the existing grayscale PNG image data verbatim, without a PDF text layer.
export function scannedPdf(image) {
  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  if (image[24] !== 8 || image[25] !== 0 || image[28] !== 0) throw Error('expected_grayscale');
  const chunks = [];
  for (let i = 8; i < image.length;) {
    const len = image.readUInt32BE(i);
    if (image.toString('ascii', i + 4, i + 8) === 'IDAT')
      chunks.push(image.subarray(i + 8, i + 8 + len));
    i += len + 12;
  }
  const bytes = Buffer.concat(chunks);
  const ops = `q ${width} 0 0 ${height} 0 0 cm /Picture Do Q\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Picture 4 0 R >> >> /Contents 5 0 R >>`,
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /FlateDecode /DecodeParms << /Predictor 15 /Columns ${width} >> /Length ${bytes.length} >>\nstream\n${bytes.toString('latin1')}\nendstream`,
    `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
  ];
  let output = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  for (const [i, obj] of objects.entries()) {
    offsets.push(String(output.length).padStart(10, '0') + ' 00000 n ');
    output += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  output += `xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${output.length}\n%%EOF\n`;
  return Buffer.from(output, 'latin1');
}
