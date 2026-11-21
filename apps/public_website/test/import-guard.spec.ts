import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

function findFiles(dir: string, extList: string[]): string[] {
  const result: string[] = [];
  if (!fs.existsSync(dir)) return result;
  const items = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (item.name === 'node_modules' || item.name === '.next' || item.name === 'dist') {
        continue;
      }
      result.push(...findFiles(fullPath, extList));
    } else if (item.isFile() && extList.some((ext) => item.name.endsWith(ext))) {
      result.push(fullPath);
    }
  }
  return result;
}

describe('Stage 2 Mock Isolation & Removal Guard', () => {
  it('confirms lib/data/mock is deleted and no source file imports mock data', () => {
    const rootDir = path.resolve(__dirname, '..');
    const mockDir = path.join(rootDir, 'lib', 'data', 'mock');

    // Mock folder must be deleted in Stage 2
    expect(fs.existsSync(mockDir), 'lib/data/mock directory should be deleted in Stage 2').toBe(false);

    const allTsFiles = findFiles(rootDir, ['.ts', '.tsx']);
    const violations: { file: string; line: string }[] = [];

    for (const file of allTsFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');

      lines.forEach((line) => {
        if (/import\s+.*from\s+['"].*(data\/mock|\/mock\/).*['"]/.test(line)) {
          violations.push({ file: path.relative(rootDir, file), line: line.trim() });
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
