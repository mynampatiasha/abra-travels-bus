import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { PlainTextBody } from '../components/plain-text-body';

describe('PlainTextBody component', () => {
  it('renders paragraphs and headings safely without executing scripts', () => {
    const maliciousContent = `1. Terms of Service
Welcome to Abra Travels.

2. Dangerous Script Test
<script>window.__xss_executed = true;</script>
This is safe text after script.

3. Final Section
Safe travels with verified operators.`;

    const { container } = render(<PlainTextBody content={maliciousContent} />);

    // Headings should be rendered as h3 elements
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings.length).toBe(3);
    expect(headings[0]?.textContent).toBe('1. Terms of Service');
    expect(headings[1]?.textContent).toBe('2. Dangerous Script Test');
    expect(headings[2]?.textContent).toBe('3. Final Section');

    // No <script> element should EVER exist in the DOM
    const scriptElements = container.querySelectorAll('script');
    expect(scriptElements.length).toBe(0);

    // The script tag must be rendered as escaped harmless text inside a <p>
    const pElements = container.querySelectorAll('p');
    expect(pElements.length).toBeGreaterThan(0);

    // Check that script string is text content, not an executable tag
    expect(container.textContent).toContain('<script>window.__xss_executed = true;</script>');
    expect((window as unknown as { __xss_executed?: boolean }).__xss_executed).toBeUndefined();
  });
});
