import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { RouteScheduleSummary } from '../components/route-schedule-summary';
import { FAKE } from './fake-api';

describe('times are shown in India time, whatever the server clock', () => {
  it('a bus leaving at 17:00 UTC shows 10:30 pm', () => {
    process.env.TZ = 'UTC';
    const trip = { ...FAKE.TRIP, departureAt: '2026-11-20T17:00:00.000Z', arrivalAt: '2026-11-20T18:15:00.000Z' };
    render(<RouteScheduleSummary trips={[trip]} />);
    expect(screen.getByText(/10:30\s?pm/i)).toBeInTheDocument();
    expect(screen.queryByText(/05:00\s?pm/i)).toBeNull();
  });
});
