import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ChessBoard from './ChessBoard';

afterEach(cleanup);

const startFen = new Chess().fen();

describe('ChessBoard interaction and preferences', () => {
  it('submits a legal click-to-move without changing the authoritative position', () => {
    const onMove = vi.fn();
    render(<ChessBoard fen={startFen} onMove={onMove} />);
    const source = screen.getByRole('gridcell', { name: 'e2 branca p' });
    const target = screen.getByRole('gridcell', { name: 'e4' });

    fireEvent.click(source);
    expect(target.classList.contains('target')).toBe(true);
    fireEvent.click(target);

    expect(onMove).toHaveBeenCalledWith('e2', 'e4');
    expect(screen.getByRole('gridcell', { name: 'e2 branca p' })).toBeTruthy();
    expect(screen.getByRole('gridcell', { name: 'e4' })).toBeTruthy();
  });

  it('rejects an illegal click target without invoking the move handler', () => {
    const onMove = vi.fn();
    render(<ChessBoard fen={startFen} onMove={onMove} />);

    fireEvent.click(screen.getByRole('gridcell', { name: 'e2 branca p' }));
    fireEvent.click(screen.getByRole('gridcell', { name: 'e5' }));

    expect(onMove).not.toHaveBeenCalled();
  });

  it('submits legal drag-and-drop moves through the same move handler', () => {
    const onMove = vi.fn();
    const values = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: 'none',
      setData: (type: string, value: string) => values.set(type, value),
      getData: (type: string) => values.get(type) ?? '',
    } as unknown as DataTransfer;
    render(<ChessBoard fen={startFen} onMove={onMove} />);
    const source = screen.getByRole('gridcell', { name: 'e2 branca p' });
    const target = screen.getByRole('gridcell', { name: 'e4' });

    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    expect(onMove).toHaveBeenCalledWith('e2', 'e4');
  });

  it('requires an explicit promotion choice', () => {
    const onMove = vi.fn();
    const fen = '7k/P7/8/8/8/8/8/7K w - - 0 1';
    render(<ChessBoard fen={fen} onMove={onMove} />);

    fireEvent.click(screen.getByRole('gridcell', { name: 'a7 branca p' }));
    fireEvent.click(screen.getByRole('gridcell', { name: 'a8' }));
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Promover para q' }));

    expect(onMove).toHaveBeenCalledWith('a7', 'a8', 'q');
  });

  it('animates only after the server supplies the confirmed FEN', () => {
    const onMove = vi.fn();
    const after = new Chess(startFen);
    const move = after.move('e4');
    const { rerender } = render(<ChessBoard fen={startFen} onMove={onMove} />);
    fireEvent.click(screen.getByRole('gridcell', { name: 'e2 branca p' }));
    fireEvent.click(screen.getByRole('gridcell', { name: 'e4' }));

    expect(screen.getByRole('gridcell', { name: 'e4' })).toBeTruthy();
    expect(onMove).toHaveBeenCalledTimes(1);
    rerender(<ChessBoard
      fen={after.fen()}
      lastMove={{ san: move.san, fenBefore: startFen, fenAfter: after.fen() }}
      onMove={onMove}
    />);

    expect(screen.getByRole('gridcell', { name: 'e4 branca p' }).querySelector('.piece-animated')).toBeTruthy();
  });

  it('applies saved board options and keeps responsive breakpoints defined', () => {
    render(
      <ChessBoard
        fen={startFen}
        theme="wood"
        pieceSet="letters"
        showCoordinates={false}
        showMoveEffects={false}
        onMove={() => undefined}
      />,
    );
    const board = screen.getByRole('grid');
    expect(board.getAttribute('data-theme')).toBe('wood');
    expect(board.querySelector('.board-coordinate')).toBeNull();
    expect(board.querySelector('.letters-piece')?.textContent).toBe('R');

    const styles = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8');
    expect(styles).toMatch(/@media\s*\(max-width:\s*850px\)[\s\S]*?\.game-layout[^}]*grid-template-columns:\s*1fr/);
    expect(styles).toMatch(/@media\s*\(max-width:\s*380px\)/);
  });
});
