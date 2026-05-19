using System.Collections.Concurrent;
using System.Security.Cryptography;

namespace Fia.Game;

public sealed class GameManager
{
    private readonly ConcurrentDictionary<string, GameState> _games = new();
    private readonly Random _rng = new();

    /// <summary>Fired for every game change, chat message and WebRTC signal.</summary>
    public event Action<GameEvent>? Events;

    private void Raise(string code, string kind, string? target = null,
        string? from = null, string? payload = null)
        => Events?.Invoke(new GameEvent
        {
            Code = code, Kind = kind,
            TargetPlayerId = target, FromPlayerId = from, Payload = payload
        });

    // ---- lobby -----------------------------------------------------------

    public GameState Create(bool isPrivate)
    {
        string code;
        do { code = NewCode(); } while (_games.ContainsKey(code));
        var g = new GameState { Code = code, IsPrivate = isPrivate };
        _games[code] = g;
        return g;
    }

    public GameState? Get(string code)
        => _games.TryGetValue(code.ToUpperInvariant(), out var g) ? g : null;

    public IReadOnlyList<GameState> PublicGames()
        => _games.Values
            .Where(g => !g.IsPrivate && g.Phase == GamePhase.Lobby && !g.IsFull)
            .OrderByDescending(g => g.CreatedAt)
            .ToList();

    public (GameState game, Player player)? Join(string code, string name)
    {
        var g = Get(code);
        if (g is null || g.IsFull || g.Phase == GamePhase.Finished) return null;
        lock (g)
        {
            if (g.IsFull) return null;
            var seat = g.Players.Count;
            var player = new Player
            {
                Name = string.IsNullOrWhiteSpace(name) ? $"Spelare {seat + 1}" : name.Trim(),
                Seat = seat,
                Color = (FiaColor)seat
            };
            g.Players.Add(player);
            SystemChat(g, $"{player.Name} anslöt till spelet.");
            Raise(g.Code, "state");
            return (g, player);
        }
    }

    /// <summary>Reconnect an existing player (e.g. after a browser refresh).</summary>
    public (GameState game, Player player)? Rejoin(string code, string playerId)
    {
        var g = Get(code);
        var p = g?.Players.FirstOrDefault(x => x.Id == playerId);
        if (g is null || p is null) return null;
        if (!p.Connected)
        {
            p.Connected = true;
            Raise(g.Code, "state");
        }
        return (g, p);
    }

    public void Rename(string code, string playerId, string newName)
    {
        var g = Get(code);
        var p = g?.Players.FirstOrDefault(x => x.Id == playerId);
        if (g is null || p is null) return;
        newName = newName.Trim();
        if (newName.Length == 0 || newName == p.Name) return;
        if (newName.Length > 20) newName = newName[..20];
        var old = p.Name;
        p.Name = newName;
        SystemChat(g, $"{old} bytte namn till {newName}.");
        Raise(g.Code, "state");
    }

    public void SetConnected(string code, string playerId, bool connected)
    {
        var g = Get(code);
        var p = g?.Players.FirstOrDefault(x => x.Id == playerId);
        if (g is null || p is null || p.Connected == connected) return;
        p.Connected = connected;
        Raise(g.Code, "state");
    }

    public void Start(string code, string playerId)
    {
        var g = Get(code);
        if (g is null) return;
        lock (g)
        {
            // only the host (first seat) may start, needs >= 2 players
            if (g.Phase != GamePhase.Lobby || g.Players.Count < 2) return;
            if (g.Players.FirstOrDefault()?.Id != playerId) return;
            g.Phase = GamePhase.Playing;
            g.CurrentSeat = 0;
            g.LastRoll = null;
            g.AwaitingMove = false;
            SystemChat(g, "Spelet har börjat! Lycka till.");
            Raise(g.Code, "state");
        }
    }

    // ---- gameplay --------------------------------------------------------

    public void Roll(string code, string playerId)
    {
        var g = Get(code);
        if (g is null) return;
        lock (g)
        {
            if (g.Phase != GamePhase.Playing || g.AwaitingMove) return;
            var cur = g.Current;
            if (cur is null || cur.Id != playerId) return;

            int die = _rng.Next(1, 7);
            g.LastRoll = die;

            var legal = FiaRules.LegalPieceIds(cur, die).ToList();
            if (legal.Count == 0)
            {
                SystemChat(g, $"{cur.Name} slog {die} men kan inte flytta.");
                if (die != 6) AdvanceTurn(g);
                else g.LastRoll = null; // extra roll for a six
            }
            else
            {
                g.AwaitingMove = true;
            }
            Raise(g.Code, "state");
        }
    }

    public void MovePiece(string code, string playerId, int pieceId)
    {
        var g = Get(code);
        if (g is null) return;
        lock (g)
        {
            if (g.Phase != GamePhase.Playing || !g.AwaitingMove) return;
            var cur = g.Current;
            if (cur is null || cur.Id != playerId || g.LastRoll is null) return;

            int die = g.LastRoll.Value;
            if (!FiaRules.LegalPieceIds(cur, die).Contains(pieceId)) return;

            var knocked = FiaRules.ApplyMove(g, cur, pieceId, die);
            foreach (var oppId in knocked.Distinct())
            {
                var opp = g.Players.First(p => p.Id == oppId);
                SystemChat(g, $"Knuff! {cur.Name} skickade hem {opp.Name}.");
            }

            g.AwaitingMove = false;

            if (FiaRules.HasWon(cur))
            {
                g.Phase = GamePhase.Finished;
                g.WinnerId = cur.Id;
                SystemChat(g, $"🏆 {cur.Name} vann spelet!");
            }
            else if (die == 6)
            {
                g.LastRoll = null; // same player rolls again
            }
            else
            {
                AdvanceTurn(g);
            }
            Raise(g.Code, "state");
        }
    }

    private void AdvanceTurn(GameState g)
    {
        g.LastRoll = null;
        g.AwaitingMove = false;
        for (int i = 0; i < g.Players.Count; i++)
        {
            g.CurrentSeat = (g.CurrentSeat + 1) % g.Players.Count;
            var next = g.Current;
            if (next is not null && !FiaRules.HasWon(next)) break;
        }
    }

    // ---- chat & signaling ------------------------------------------------

    public void SendChat(string code, string playerId, string text)
    {
        var g = Get(code);
        var p = g?.Players.FirstOrDefault(x => x.Id == playerId);
        if (g is null || p is null || string.IsNullOrWhiteSpace(text)) return;
        g.Chat.Add(new ChatMessage { Sender = p.Name, Text = text.Trim() });
        if (g.Chat.Count > 200) g.Chat.RemoveAt(0);
        Raise(g.Code, "chat");
    }

    private void SystemChat(GameState g, string text)
        => g.Chat.Add(new ChatMessage { Sender = "System", Text = text, System = true });

    /// <summary>Relay a WebRTC SDP/ICE payload to a specific peer.</summary>
    public void Signal(string code, string fromId, string targetId, string payload)
        => Raise(code, "signal", target: targetId, from: fromId, payload: payload);

    private static string NewCode()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        Span<char> c = stackalloc char[6];
        for (int i = 0; i < c.Length; i++)
            c[i] = alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)];
        return new string(c);
    }
}
