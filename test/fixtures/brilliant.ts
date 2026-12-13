// Positions for the Brilliant label. Every FEN is replayed from the game's
// moves (or checked) with chess.js in test/brilliant.test.ts.

export interface BrilliantCase {
  name: string;
  /** Moves from the start position that reach `fen`, when the position comes from a game. */
  moves?: string;
  fen: string;
  /** The move to label, UCI. */
  uci: string;
  brilliant: boolean;
}

export const CASES: BrilliantCase[] = [
  {
    name: "Legal's trap 6.Nxe5!! (queen left en prise; Bxd1 runs into Bxf7+ and Nd5#)",
    moves: '1.e4 e5 2.Nf3 Nc6 3.Bc4 d6 4.Nc3 Bg4 5.h3 Bh5',
    fen: 'r2qkbnr/ppp2ppp/2np4/4p2b/2B1P3/2N2N1P/PPPP1PP1/R1BQK2R w KQkq - 1 6',
    uci: 'f3e5',
    brilliant: true,
  },
  {
    name: 'Reti v Tartakower, Vienna 1910: 9.Qd8+!! (queen sacrifice, mate in 3)',
    moves: '1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Nf6 5.Qd3 e5 6.dxe5 Qa5+ 7.Bd2 Qxe5 8.O-O-O Nxe4',
    fen: 'rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w kq - 0 9',
    uci: 'd3d8',
    brilliant: true,
  },
  {
    name: 'Lasker v Bauer, Amsterdam 1889: 15.Bxh7+! (first bishop)',
    moves: '1.f4 d5 2.e3 Nf6 3.b3 e6 4.Bb2 Be7 5.Bd3 b6 6.Nc3 Bb7 7.Nf3 Nbd7 8.O-O O-O 9.Ne2 c5 10.Ng3 Qc7 11.Ne5 Nxe5 12.Bxe5 Qc6 13.Qe2 a6 14.Nh5 Nxh5',
    fen: 'r4rk1/1b2bppp/ppq1p3/2ppB2n/5P2/1P1BP3/P1PPQ1PP/R4RK1 w - - 0 15',
    uci: 'd3h7',
    brilliant: true,
  },
  {
    name: 'Lasker v Bauer, Amsterdam 1889: 17.Bxg7!! (second bishop)',
    moves:
      '1.f4 d5 2.e3 Nf6 3.b3 e6 4.Bb2 Be7 5.Bd3 b6 6.Nc3 Bb7 7.Nf3 Nbd7 8.O-O O-O 9.Ne2 c5 10.Ng3 Qc7 11.Ne5 Nxe5 12.Bxe5 Qc6 13.Qe2 a6 14.Nh5 Nxh5 15.Bxh7+ Kxh7 16.Qxh5+ Kg8',
    fen: 'r4rk1/1b2bpp1/ppq1p3/2ppB2Q/5P2/1P2P3/P1PP2PP/R4RK1 w - - 1 17',
    uci: 'e5g7',
    brilliant: true,
  },
  {
    name: 'Morphy v Duke Karl and Count Isouard, Paris 1858: 16.Qb8+!! (queen sacrifice, mate next move)',
    moves:
      '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7',
    fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16',
    uci: 'b3b8',
    brilliant: true,
  },
  {
    name: 'Smothered mate: Qg8+!! Rxg8 Nf7#',
    fen: 'r4r1k/6pp/7N/8/2Q5/8/1q4PP/7K w - - 0 1',
    uci: 'c4g8',
    brilliant: true,
  },
  {
    name: 'Plain recapture: 4...dxc6 in the Ruy Lopez Exchange',
    moves: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Bxc6',
    fen: 'r1bqkbnr/1ppp1ppp/p1B5/4p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4',
    uci: 'd7c6',
    brilliant: false,
  },
  {
    name: 'Simple trade: 4.Bxc6 (bishop for knight)',
    moves: '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6',
    fen: 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4',
    uci: 'b5c6',
    brilliant: false,
  },
  {
    name: 'Hanging piece blunder: 2.Ba6??',
    moves: '1.e4 e5',
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    uci: 'f1a6',
    brilliant: false,
  },
  {
    name: 'Already winning: Lasker v Bauer 17.Bxg7 with Black a queen down',
    fen: 'r4rk1/1b2bpp1/pp2p3/2ppB2Q/5P2/1P2P3/P1PP2PP/R4RK1 w - - 1 17',
    uci: 'e5g7',
    brilliant: false,
  },
  {
    name: 'Forced loss: the king steps out of a knight fork and the rook on a1 is lost whatever White plays',
    fen: '4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1',
    uci: 'e1d2',
    brilliant: false,
  },
];
