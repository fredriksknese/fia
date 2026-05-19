namespace Fia.Game;

public enum FiaColor { Red = 0, Blue = 1, Yellow = 2, Green = 3 }

public enum GamePhase { Lobby, Playing, Finished }

public sealed class Piece
{
    public int Id { get; set; }
    // -1 = in yard (bo); 0..50 = shared ring (relative to own start);
    // 51..56 = private home stretch; 57 = finished (in mål).
    public int Steps { get; set; } = -1;

    public bool InYard => Steps == -1;
    public bool Finished => Steps == 57;
    public bool OnRing => Steps >= 0 && Steps <= 50;
}

public sealed class Player
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = "Spelare";
    public FiaColor Color { get; set; }
    public int Seat { get; set; }
    public bool Connected { get; set; } = true;
    public Piece[] Pieces { get; } =
    [
        new() { Id = 0 }, new() { Id = 1 }, new() { Id = 2 }, new() { Id = 3 }
    ];

    public bool HasWon => Pieces.All(p => p.Finished);
}

public sealed class ChatMessage
{
    public string Sender { get; set; } = "";
    public string Text { get; set; } = "";
    public DateTime At { get; set; } = DateTime.UtcNow;
    public bool System { get; set; }
}

public sealed class GameState
{
    public string Code { get; set; } = "";
    public bool IsPrivate { get; set; }
    public GamePhase Phase { get; set; } = GamePhase.Lobby;
    public List<Player> Players { get; } = new();
    public List<ChatMessage> Chat { get; } = new();

    public int CurrentSeat { get; set; }
    public int? LastRoll { get; set; }
    public string? WinnerId { get; set; }
    public bool AwaitingMove { get; set; }
    public DateTime CreatedAt { get; } = DateTime.UtcNow;

    // Ring start offset per color into the shared 52-cell loop.
    public static readonly int[] StartIndex = { 0, 13, 26, 39 };

    public Player? Current =>
        Players.FirstOrDefault(p => p.Seat == CurrentSeat);

    public bool IsFull => Players.Count >= 4;
}

public sealed class GameEvent
{
    public required string Code { get; init; }
    public required string Kind { get; init; } // "state", "chat", "signal"
    public string? TargetPlayerId { get; init; }
    public string? FromPlayerId { get; init; }
    public string? Payload { get; init; }
}
