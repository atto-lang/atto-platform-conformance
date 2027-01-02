using Ores.Net.Runtime.Deploy;

static void Check(bool ok) {
    if (!ok) throw new Exception("unexpected handoff result");
}
static void Fenced(Action attempt) {
    try { attempt(); }
    catch (InvalidOperationException e) when (e.Message.Contains("no longer owns")) { return; }
    throw new Exception("obsolete owner wrote after handoff");
}
static void WaitForSupervisor(string phase) {
    Console.WriteLine(phase);
    Check(Console.Read() == '!');
}
using var db = new AttoSqliteActorStoreV1(args[0]);
var key = new AttoDurableAddressV1("tenant", "domain", "meter", "k");
AttoDurableShardClaimV1 Claim(string who) =>
    db.Share("tenant", "domain", "meter", who, 1, TimeSpan.FromMinutes(3), []).Claims.Single();
switch (args[1]) {
    case "start":
        var a = Claim("A");
        Check(db.Bootstrap(key, "meter", [0]));
        var old = db.Activate(key, a);
        Check(db.Enqueue(key, new("x", [1])) && db.Enqueue(key, new("y", [2])));
        db.Commit(key, old.Epoch, "x", new("meter", 1, [1]), [new("x/0", [1])]);
        WaitForSupervisor("live");
        Fenced(() => db.Commit(key, old.Epoch, "y", new("meter", 2, [2]), []));
        Fenced(() => db.Acknowledge(key, old.Epoch, "x/0"));
        break;
    case "move":
        db.Leave("tenant", "domain", "meter", "A");
        Check(Claim("B").Epoch == 2);
        break;
    case "commit":
        var next = db.Activate(key, Claim("B"));
        Check(next.Epoch == 2 && next.Snapshot.Version == 1 && next.Snapshot.State is [1]);
        Check(next.Inbox is [{Id: "y", Payload: [2]}] && next.Outbox is [{Id: "x/0"}]);
        db.Acknowledge(key, next.Epoch, "x/0");
        db.Commit(key, next.Epoch, "y", new("meter", 2, [2]), [new("y/0", [2])]);
        WaitForSupervisor("committed");
        throw new Exception("expected SIGKILL");
    case "recover":
        db.Leave("tenant", "domain", "meter", "B");
        var c = Claim("C");
        var saved = db.Activate(key, c);
        Check(saved.Epoch == 3 && saved.Snapshot.Version == 2 && saved.Snapshot.State is [2]);
        Check(saved.Inbox.Count == 0 && saved.Outbox is [{Id: "y/0", Payload: [2]}]);
        db.Acknowledge(key, saved.Epoch, "y/0");
        Check(db.Activate(key, c).Outbox.Count == 0);
        break;
    default: throw new ArgumentException();
}
