namespace Fia.Game;

/// <summary>
/// Rules for Fia med knuff (simplified classic variant):
/// need a 6 to leave the yard, rolling a 6 grants another turn,
/// landing exactly on a lone opponent piece knocks it home ("knuff"),
/// and a piece must reach the goal by an exact count.
/// </summary>
public static class FiaRules
{
    public const int RingLength = 52;
    public const int FinishStep = 57;

    public static int AbsoluteCell(FiaColor color, int steps)
        => (GameState.StartIndex[(int)color] + steps) % RingLength;

    public static bool CanLeaveYard(int die) => die == 6;

    public static IEnumerable<int> LegalPieceIds(Player player, int die)
    {
        foreach (var pc in player.Pieces)
        {
            if (pc.Finished) continue;
            if (pc.InYard)
            {
                if (CanLeaveYard(die)) yield return pc.Id;
            }
            else if (pc.Steps + die <= FinishStep)
            {
                yield return pc.Id;
            }
        }
    }

    /// <summary>
    /// Applies a move for the given piece. Returns the ids of opponent
    /// players whose pieces were knocked back (for sound/animation).
    /// </summary>
    public static List<string> ApplyMove(GameState game, Player player, int pieceId, int die)
    {
        var knocked = new List<string>();
        var pc = player.Pieces.First(p => p.Id == pieceId);

        if (pc.InYard)
            pc.Steps = 0;          // enter on own start cell
        else
            pc.Steps += die;

        // Knuff only happens on the shared ring, never in the home stretch.
        if (pc.OnRing)
        {
            int cell = AbsoluteCell(player.Color, pc.Steps);
            foreach (var opp in game.Players.Where(p => p.Id != player.Id))
            {
                foreach (var op in opp.Pieces)
                {
                    if (op.OnRing && AbsoluteCell(opp.Color, op.Steps) == cell)
                    {
                        op.Steps = -1; // knocked back to the yard
                        knocked.Add(opp.Id);
                    }
                }
            }
        }

        return knocked;
    }

    public static bool HasWon(Player p) => p.Pieces.All(pc => pc.Finished);
}
