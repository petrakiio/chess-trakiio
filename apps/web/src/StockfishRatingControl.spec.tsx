import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import StockfishRatingControl from './StockfishRatingControl';

afterEach(cleanup);

describe('StockfishRatingControl', () => {
  it.each(['10', '1234', '2800'])('keeps slider and numeric value synchronized at %s', (rating) => {
    const onChange = vi.fn();
    const { rerender } = render(<StockfishRatingControl value="1200" onChange={onChange} />);
    const slider = screen.getByRole('slider', { name: 'Rating do Stockfish' });
    const input = screen.getByRole('spinbutton', { name: 'Rating numérico do Stockfish' });

    expect(slider.getAttribute('min')).toBe('10');
    expect(slider.getAttribute('max')).toBe('2800');
    fireEvent.change(input, { target: { value: rating } });
    expect(onChange).toHaveBeenCalledWith(rating);
    rerender(<StockfishRatingControl value={rating} onChange={onChange} />);
    expect((screen.getByRole('slider') as HTMLInputElement).value).toBe(rating);
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe(rating);
    fireEvent.change(slider, { target: { value: rating } });
    expect(onChange).toHaveBeenLastCalledWith(rating);
    expect(input.getAttribute('step')).toBe('1');
  });

  it('marks fractional and out-of-range values invalid', () => {
    render(<StockfishRatingControl value="2801" onChange={() => undefined} />);

    expect(screen.getByRole('spinbutton').getAttribute('aria-invalid')).toBe('true');
  });

  it('supports the trainer-specific minimum rating', () => {
    render(<StockfishRatingControl value="300" minRating={300} onChange={() => undefined} />);

    expect(screen.getByRole('slider').getAttribute('min')).toBe('300');
    expect(screen.getByRole('spinbutton').getAttribute('min')).toBe('300');
    expect(screen.getByRole('spinbutton').getAttribute('aria-invalid')).toBe('false');
  });
});
