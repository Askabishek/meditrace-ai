import fs from 'node:fs';
import path from 'node:path';

function buildSyntheticPdf(lines) {
  const ops = lines
    .map((line, idx) => {
      const escaped = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      const y = 740 - idx * 20;
      return `BT /F1 11 Tf 60 ${y} Td (${escaped}) Tj ET`;
    })
    .join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(ops, 'ascii')} >> stream\n${ops}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

const outDir = path.resolve('sample-synthetic-records');
fs.mkdirSync(outDir, { recursive: true });

fs.writeFileSync(
  path.join(outDir, 'synthetic-lipid-panel.pdf'),
  buildSyntheticPdf([
    'SYNTHETIC MEDICAL RECORD - FOR TESTING ONLY',
    'Patient: Alex Morgan (Synthetic)',
    'Report Type: Fasting Lipid & Metabolic Panel',
    'Date: 2026-11-15',
    'Total Cholesterol: 214 mg/dL (Reference: <200 mg/dL)',
    'LDL Cholesterol: 138 mg/dL (Reference: <100 mg/dL)',
    'HDL Cholesterol: 54 mg/dL (Reference: >40 mg/dL)',
    'Triglycerides: 110 mg/dL (Reference: <150 mg/dL)',
    'HbA1c: 5.5% (Reference: <5.7%)',
    'Fasting Glucose: 92 mg/dL (Reference: 70-99 mg/dL)',
    'Notes: Discuss dietary lifestyle follow-up at next primary care visit.',
  ])
);

fs.writeFileSync(
  path.join(outDir, 'synthetic-prescription.pdf'),
  buildSyntheticPdf([
    'SYNTHETIC PRESCRIPTION RECORD - FOR TESTING ONLY',
    'Patient: Alex Morgan (Synthetic)',
    'Prescriber: Dr. Jordan Patel, MD (Synthetic)',
    'Medication: Rosuvastatin Calcium 10 mg Tablet',
    'Instructions: Take 1 tablet by mouth once daily in the evening.',
    'Refills Remaining: 3',
    'Pharmacy: Valley Community Pharmacy',
  ])
);

console.log(`Created synthetic test PDFs in ${outDir}`);
