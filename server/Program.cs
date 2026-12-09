// Mon budget — API (chat Claude, notifications Web Push, sauvegardes)
// Secrets via variables d'environnement : App__Key, Anthropic__ApiKey, Vapid__PublicKey, Vapid__PrivateKey
// Générer les clés VAPID :  dotnet run -- vapid
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using WebPush;

if (args.Contains("vapid"))
{
    var k = VapidHelper.GenerateVapidKeys();
    Console.WriteLine($"Vapid__PublicKey={k.PublicKey}\nVapid__PrivateKey={k.PrivateKey}");
    return;
}

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton<Store>();
builder.Services.AddHttpClient("anthropic", c =>
{
    c.BaseAddress = new Uri("https://api.anthropic.com/");
    c.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddHostedService<Reminders>();
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddFixedWindowLimiter("chat", w => { w.PermitLimit = 20; w.Window = TimeSpan.FromMinutes(1); w.QueueLimit = 0; });
});
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 4 * 1024 * 1024);

var app = builder.Build();
var cfg = app.Configuration;
var appKey = cfg["App:Key"] ?? "";
if (appKey.Length < 24) throw new InvalidOperationException("App__Key manquante ou trop courte (24 caractères minimum).");

app.UseRateLimiter();

// Toutes les routes /api sauf /api/health exigent la clé de l'application (comparaison à temps constant)
app.Use(async (ctx, next) =>
{
    var p = ctx.Request.Path;
    if (p.StartsWithSegments("/api") && !p.StartsWithSegments("/api/health"))
    {
        var given = ctx.Request.Headers["X-App-Key"].ToString();
        if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(appKey)))
        {
            ctx.Response.StatusCode = 401;
            return;
        }
    }
    await next();
});

app.MapGet("/api/health", () => Results.Ok(new { ok = true }));
app.MapGet("/api/ping", () => Results.Ok(new { ok = true, chat = !string.IsNullOrEmpty(cfg["Anthropic:ApiKey"]), push = !string.IsNullOrEmpty(cfg["Vapid:PublicKey"]) }));

// ---------- Chat : relais vers l'API Claude (la clé ne quitte jamais le serveur) ----------
app.MapPost("/api/chat", async (JsonObject body, IHttpClientFactory hf, CancellationToken ct) =>
{
    var apiKey = cfg["Anthropic:ApiKey"];
    if (string.IsNullOrEmpty(apiKey)) return Results.Problem("Chat non configuré", statusCode: 503);

    // On ne transmet que ce qui est attendu ; le modèle et la taille sont fixés par le serveur
    var req = new JsonObject
    {
        ["model"] = cfg["Anthropic:Model"] ?? "claude-haiku-5-5",
        ["max_tokens"] = int.TryParse(cfg["Anthropic:MaxTokens"], out var mt) ? mt : 1024,
        ["messages"] = body["messages"]?.DeepClone() ?? new JsonArray(),
    };
    if (body["system"] is JsonValue sys) req["system"] = sys.DeepClone();
    if (body["tools"] is JsonArray tools) req["tools"] = tools.DeepClone();

    using var msg = new HttpRequestMessage(HttpMethod.Post, "v1/messages")
    {
        Content = new StringContent(req.ToJsonString(), Encoding.UTF8, "application/json")
    };
    msg.Headers.Add("x-api-key", apiKey);
    msg.Headers.Add("anthropic-version", "2023-06-01");
    var res = await hf.CreateClient("anthropic").SendAsync(msg, ct);
    var text = await res.Content.ReadAsStringAsync(ct);
    return Results.Content(text, "application/json", Encoding.UTF8, (int)res.StatusCode);
}).RequireRateLimiting("chat");

// ---------- Notifications Web Push ----------
app.MapGet("/api/push/key", () => Results.Ok(new { key = cfg["Vapid:PublicKey"] }));

app.MapPost("/api/push/subscribe", async (SubscribeDto dto, Store store) =>
{
    if (string.IsNullOrEmpty(dto.Endpoint) || dto.Keys is null) return Results.BadRequest();
    await store.Update(s =>
    {
        s.Subs.RemoveAll(x => x.Endpoint == dto.Endpoint);
        s.Subs.Add(new Sub(dto.Endpoint, dto.Keys.P256dh, dto.Keys.Auth, dto.Schedule ?? new(), new()));
    });
    return Results.Ok();
});

app.MapPost("/api/push/schedule", async (ScheduleDto dto, Store store) =>
{
    var found = false;
    await store.Update(s =>
    {
        var i = s.Subs.FindIndex(x => x.Endpoint == dto.Endpoint);
        if (i >= 0) { s.Subs[i] = s.Subs[i] with { Schedule = dto.Schedule ?? new() }; found = true; }
    });
    return found ? Results.Ok() : Results.NotFound();
});

app.MapPost("/api/push/test", async (EndpointDto dto, Store store) =>
{
    var sub = (await store.Read()).Subs.FirstOrDefault(x => x.Endpoint == dto.Endpoint);
    if (sub is null) return Results.NotFound();
    await Reminders.Send(cfg, sub, "Mon budget", "Les notifications fonctionnent.", "test");
    return Results.Ok();
});

// ---------- Sauvegardes ----------
app.MapPost("/api/backup", async (HttpRequest r, CancellationToken ct) =>
{
    using var doc = await JsonDocument.ParseAsync(r.Body, cancellationToken: ct); // rejette ce qui n'est pas du JSON
    if (!doc.RootElement.TryGetProperty("app", out var a) || a.GetString() != "mon-budget") return Results.BadRequest();
    var dir = Path.Combine(cfg["App:DataDir"]!, "backups");
    Directory.CreateDirectory(dir);
    var name = $"{DateTime.UtcNow:yyyyMMdd-HHmmss}.json";
    await File.WriteAllTextAsync(Path.Combine(dir, name), doc.RootElement.GetRawText(), ct);
    var keep = int.TryParse(cfg["App:KeepBackups"], out var k) ? k : 30;
    foreach (var old in Directory.GetFiles(dir, "*.json").OrderByDescending(f => f).Skip(keep)) File.Delete(old);
    return Results.Ok(new { saved = name });
});

app.MapGet("/api/backup", (HttpRequest r) =>
{
    var dir = Path.Combine(cfg["App:DataDir"]!, "backups");
    if (!Directory.Exists(dir)) return Results.Ok(Array.Empty<string>());
    return Results.Ok(Directory.GetFiles(dir, "*.json").Select(Path.GetFileName).OrderByDescending(f => f));
});

app.MapGet("/api/backup/{name}", (string name) =>
{
    if (!System.Text.RegularExpressions.Regex.IsMatch(name, @"^\d{8}-\d{6}\.json$")) return Results.BadRequest();
    var path = Path.Combine(cfg["App:DataDir"]!, "backups", name);
    return File.Exists(path) ? Results.File(path, "application/json") : Results.NotFound();
});

app.Run();

// ---------- Types et stockage (un fichier JSON, suffisant pour un usage personnel) ----------
record KeysDto(string P256dh, string Auth);
record Debit(string N, decimal A, int D);
record SubscribeDto(string Endpoint, KeysDto? Keys, List<Debit>? Schedule);
record ScheduleDto(string Endpoint, List<Debit>? Schedule);
record EndpointDto(string Endpoint);
record Sub(string Endpoint, string P256dh, string Auth, List<Debit> Schedule, List<string> Sent);
class State { public List<Sub> Subs { get; set; } = new(); public string? LastRun { get; set; } }

class Store
{
    static readonly JsonSerializerOptions J = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    readonly string _path;
    readonly SemaphoreSlim _lock = new(1, 1);
    public Store(IConfiguration cfg)
    {
        Directory.CreateDirectory(cfg["App:DataDir"]!);
        _path = Path.Combine(cfg["App:DataDir"]!, "state.json");
    }
    public async Task<State> Read()
    {
        await _lock.WaitAsync();
        try { return File.Exists(_path) ? JsonSerializer.Deserialize<State>(await File.ReadAllTextAsync(_path), J) ?? new() : new(); }
        finally { _lock.Release(); }
    }
    public async Task Update(Action<State> change)
    {
        await _lock.WaitAsync();
        try
        {
            var s = File.Exists(_path) ? JsonSerializer.Deserialize<State>(await File.ReadAllTextAsync(_path), J) ?? new() : new();
            change(s);
            var tmp = _path + ".tmp";
            await File.WriteAllTextAsync(tmp, JsonSerializer.Serialize(s, J));
            File.Move(tmp, _path, true);
        }
        finally { _lock.Release(); }
    }
}

// ---------- Rappels quotidiens : 2 jours, 1 jour et le jour du prélèvement ----------
class Reminders(Store store, IConfiguration cfg, ILogger<Reminders> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var tz = TimeZoneInfo.FindSystemTimeZoneById(cfg["App:TimeZone"] ?? "America/Toronto");
        var hour = int.TryParse(cfg["App:ReminderHour"], out var h) ? h : 8;
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(10));
        do
        {
            try
            {
                var now = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, tz);
                var today = DateOnly.FromDateTime(now);
                var state = await store.Read();
                if (now.Hour >= hour && state.LastRun != today.ToString("O")) await Run(today);
            }
            catch (Exception e) { log.LogError(e, "Rappels"); }
        } while (await timer.WaitForNextTickAsync(ct));
    }

    static DateOnly NextOccurrence(DateOnly today, int day)
    {
        DateOnly On(int y, int m) => new(y, m, Math.Min(day, DateTime.DaysInMonth(y, m)));
        var d = On(today.Year, today.Month);
        if (d < today) { var n = today.AddMonths(1); d = On(n.Year, n.Month); }
        return d;
    }

    async Task Run(DateOnly today)
    {
        var state = await store.Read();
        var gone = new List<string>();
        var sentNow = new Dictionary<string, List<string>>();
        foreach (var sub in state.Subs)
        {
            var sent = new List<string>();
            foreach (var p in sub.Schedule.Where(p => p.D is >= 1 and <= 31))
            {
                var due = NextOccurrence(today, p.D);
                var gap = due.DayNumber - today.DayNumber;
                if (gap > 2) continue;
                var key = $"{p.N}|{due:O}|{gap}";
                if (sub.Sent.Contains(key)) continue;
                var when = gap switch { 0 => "aujourd'hui", 1 => "demain", _ => "dans 2 jours" };
                var ok = await Send(cfg, sub, $"Prélèvement {when}",
                    $"{p.N} : {p.A.ToString("N2", new System.Globalization.CultureInfo("fr-CA"))} $. Vérifiez que le compte est approvisionné.", key);
                if (ok is null) { gone.Add(sub.Endpoint); break; }
                if (ok == true) sent.Add(key);
            }
            sentNow[sub.Endpoint] = sent;
        }
        await store.Update(s =>
        {
            s.Subs.RemoveAll(x => gone.Contains(x.Endpoint));
            for (var i = 0; i < s.Subs.Count; i++)
                if (sentNow.TryGetValue(s.Subs[i].Endpoint, out var add))
                    s.Subs[i] = s.Subs[i] with { Sent = s.Subs[i].Sent.Concat(add).TakeLast(200).ToList() };
            s.LastRun = today.ToString("O");
        });
        log.LogInformation("Rappels envoyés pour {Date}", today);
    }

    // true : envoyé, false : échec passager, null : abonnement expiré (à supprimer)
    public static async Task<bool?> Send(IConfiguration cfg, Sub sub, string title, string body, string tag)
    {
        var vapid = new VapidDetails(cfg["Vapid:Subject"], cfg["Vapid:PublicKey"], cfg["Vapid:PrivateKey"]);
        var payload = JsonSerializer.Serialize(new { title, body, tag });
        try
        {
            await new WebPushClient().SendNotificationAsync(new PushSubscription(sub.Endpoint, sub.P256dh, sub.Auth), payload, vapid);
            return true;
        }
        catch (WebPushException e) when (e.StatusCode is System.Net.HttpStatusCode.Gone or System.Net.HttpStatusCode.NotFound) { return null; }
        catch { return false; }
    }
}
