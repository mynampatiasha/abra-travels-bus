import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { CookieBanner } from '../components/cookie-banner';

describe('Cookie banner component', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders with "Only necessary" and "Accept" buttons', () => {
    render(<CookieBanner locale="en" />);
    expect(screen.getByText(/We use necessary cookies/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Only necessary/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Accept/i })).toBeInTheDocument();
  });

  it('declines non-essential cookies by default when user selects Only necessary', () => {
    render(<CookieBanner locale="en" />);
    const onlyNecessaryBtn = screen.getByRole('button', { name: /Only necessary/i });
    fireEvent.click(onlyNecessaryBtn);
    expect(localStorage.getItem('abra_w_cookie')).toBe('min');
  });

  it('stores all cookies when user clicks Accept', () => {
    render(<CookieBanner locale="en" />);
    const acceptBtn = screen.getByRole('button', { name: /Accept/i });
    fireEvent.click(acceptBtn);
    expect(localStorage.getItem('abra_w_cookie')).toBe('all');
  });

  it('does not display if choice is already stored', () => {
    localStorage.setItem('abra_w_cookie', 'min');
    render(<CookieBanner locale="en" />);
    expect(screen.queryByText(/We use necessary cookies/i)).not.toBeInTheDocument();
  });
});
