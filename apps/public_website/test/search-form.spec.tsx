import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { HomeSearchForm } from '../components/home-search-form';
import { buildSearchHandoverUrl } from '../lib/booking-app-links';

const mockCities = [
  { id: '1', name: 'Bengaluru', state: 'Karnataka', slug: 'bengaluru' },
  { id: '2', name: 'Hyderabad', state: 'Telangana', slug: 'hyderabad' },
  { id: '3', name: 'Chennai', state: 'Tamil Nadu', slug: 'chennai' },
];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe('HomeSearchForm component', () => {
  it('renders city selects, date input, swap button, and submit button', () => {
    render(<HomeSearchForm cities={mockCities} handoverDirectly={false} />);

    expect(screen.getByLabelText(/from/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/to/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/travel date/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /search buses/i })).toBeInTheDocument();
  });

  it('swaps origin and destination cities when clicking swap button', () => {
    render(<HomeSearchForm cities={mockCities} initialFrom="Bengaluru" initialTo="Hyderabad" handoverDirectly={false} />);

    const fromSelect = screen.getByLabelText(/from/i) as HTMLSelectElement;
    const toSelect = screen.getByLabelText(/to/i) as HTMLSelectElement;

    expect(fromSelect.value).toBe('Bengaluru');
    expect(toSelect.value).toBe('Hyderabad');

    const swapButton = screen.getByLabelText(/swap/i);
    fireEvent.click(swapButton);

    expect(fromSelect.value).toBe('Hyderabad');
    expect(toSelect.value).toBe('Bengaluru');
  });

  it('shows error if origin and destination are the same', () => {
    render(<HomeSearchForm cities={mockCities} initialFrom="Bengaluru" initialTo="Bengaluru" handoverDirectly={false} />);

    const submitButton = screen.getByRole('button', { name: /search buses/i });
    fireEvent.click(submitButton);

    expect(screen.getByText('Origin and destination must be different.')).toBeInTheDocument();
  });

  it('buildSearchHandoverUrl builds the correct customer booking app handover URL', () => {
    const url = buildSearchHandoverUrl('Bengaluru', 'Hyderabad', '2026-11-15');
    expect(url).toContain('/search?');
    expect(url).toContain('from=bengaluru');
    expect(url).toContain('to=hyderabad');
    expect(url).toContain('date=2026-11-15');
  });
});
