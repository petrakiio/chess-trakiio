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
      moves={[{ ply: 1, san: move.san, fenBefore: startFen, fenAfter: after.fen() }]}
      lastMove={{ san: move.san, fenBefore: startFen, fenAfter: after.fen() }}
      onMove={onMove}
    />);

    const piece = screen.getByRole('gridcell', { name: 'e4 branca p' }).querySelector('.piece-animated');
    expect(piece).toBeTruthy();
    expect((piece as HTMLElement).style.getPropertyValue('--move-y')).toBe('200%');
    expect((piece as HTMLElement).style.getPropertyValue('--piece-animation-duration')).toBe('180ms');
  });

  it('animates all newly confirmed plies when the AI reply arrives before the next poll', () => {
    const afterPlayer = new Chess(startFen);
    const playerMove = afterPlayer.move('e4');
    const afterEngine = new Chess(afterPlayer.fen());
    const engineMove = afterEngine.move('e5');
    const { rerender } = render(<ChessBoard fen={startFen} onMove={() => undefined} />);

    rerender(<ChessBoard
      fen={afterEngine.fen()}
      moves={[
        { ply: 1, san: playerMove.san, fenBefore: startFen, fenAfter: afterPlayer.fen() },
        { ply: 2, san: engineMove.san, fenBefore: afterPlayer.fen(), fenAfter: afterEngine.fen() },
      ]}
      onMove={() => undefined}
    />);

    expect(screen.getByRole('gridcell', { name: 'e4 branca p' }).querySelector('.piece-animated')).toBeTruthy();
    expect(screen.getByRole('gridcell', { name: 'e5 preta p' }).querySelector('.piece-animated')).toBeTruthy();
  });

  it.each([
    { label: 'capture', fen: '4k3/8/8/8/8/8/1p6/KR6 w - - 0 1', san: 'Rxb2' },
    { label: 'castling', fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', san: 'O-O' },
    { label: 'promotion', fen: '7k/P7/8/8/8/8/8/7K w - - 0 1', san: 'a8=Q+' },
    { label: 'en passant', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', san: 'exd6' },
  ])('animates $label after the authoritative move arrives', ({ fen, san }) => {
    const after = new Chess(fen);
    const move = after.move(san);
    const { rerender } = render(<ChessBoard fen={fen} onMove={() => undefined} />);

    rerender(<ChessBoard
      fen={after.fen()}
      moves={[{ ply: 1, san: move.san, fenBefore: fen, fenAfter: after.fen() }]}
      lastMove={{ san: move.san, fenBefore: fen, fenAfter: after.fen() }}
      onMove={() => undefined}
    />);

    expect(screen.getByRole('grid')).toBeTruthy();
    expect(document.querySelectorAll('.piece-animated').length).toBeGreaterThanOrEqual(
      move.isKingsideCastle() || move.isQueensideCastle() ? 2 : 1,
    );
    if (move.isEnPassant()) {
      expect(screen.getByRole('gridcell', { name: 'd5' }).classList.contains('captured-square')).toBe(true);
    }
  });

  it('does not animate a takeback as if it were a new move', () => {
    const after = new Chess(startFen);
    after.move('e4');
    const { rerender } = render(<ChessBoard fen={after.fen()} onMove={() => undefined} />);

    rerender(<ChessBoard fen={startFen} moves={[]} onMove={() => undefined} />);

    expect(document.querySelector('.piece-animated')).toBeNull();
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
    expect(styles).toMatch(/\.piece-animated\s*\{\s*animation:\s*piece-slide var\(--piece-animation-duration,180ms\)/);
    expect(styles).toMatch(/from\s*\{\s*transform:\s*translate3d\(var\(--move-x\),var\(--move-y\),0\)/);
    expect(styles).not.toMatch(/\.piece-animated[^}]*animation-delay:\s*(?!0s|0ms)/);
  });
});
