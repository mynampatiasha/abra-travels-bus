import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LivePosition } from '../components/live-position';
import { RefreshBar } from '../components/refresh-bar';

describe('Live bus tracking on the website', () => {
  it('shows the position, arrival, stops, a map and the map link', () => {
    render(
      <LivePosition
        latitude={16.5}
        longitude={80.6}
        isLive
        lastSeenSecondsAgo={30}
        etaMinutes={95}
        speed={54.4}
        nextStopName="Eluru"
        progressPercent={40}
        stops={[
          { name: 'Vijayawada', latitude: 16.5, longitude: 80.6, arrived: true },
          { name: 'Eluru', latitude: 16.7, longitude: 81.1, arrived: false, etaMinutes: 25 },
        ]}
        waitingText="waiting"
      />,
    );
    expect(screen.getByText('1 h 35 min')).toBeInTheDocument();
    expect(screen.getByText('54 km/h')).toBeInTheDocument();
    expect(screen.getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('in 25 min')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByTitle('Map showing the bus').getAttribute('src')).toContain('marker=16.50000,80.60000');
    expect(screen.getByRole('link', { name: 'Open the bus position on a map' })).toBeInTheDocument();
  });

  it('does not say "0 min" for a late bus that is still far away', () => {
    render(
      <LivePosition
        latitude={16.2}
        longitude={78}
        isLive
        etaMinutes={0}
        progressPercent={29}
        nextStopName="Majestic"
        stops={[{ name: 'Majestic', latitude: 12.98, longitude: 77.57, arrived: false, etaMinutes: 0 }]}
        waitingText="waiting"
      />,
    );
    expect(screen.getByText('Scheduled time has passed')).toBeInTheDocument();
    expect(screen.queryByText(/0 min/)).not.toBeInTheDocument();
  });

  it('draws no map without a position', () => {
    render(<LivePosition waitingText="The bus has not started." />);
    expect(screen.getByText('The bus has not started.')).toBeInTheDocument();
    expect(screen.queryByTitle('Map showing the bus')).not.toBeInTheDocument();
  });

  it('refreshes on the button and says when it could not', async () => {
    const refresh = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    render(<RefreshBar refresh={refresh} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    });
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Updated'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    });
    expect(screen.getByRole('status').textContent).toContain('Could not refresh');
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
