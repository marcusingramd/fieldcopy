using System.Globalization;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

public enum Field { Call, Report, Name, Place, Number, State }

/// <summary>A practice contact with made-up stations. `Turn` is how long to wait, in dits.</summary>
public sealed record QsoKind(string Label, string Text, int Count, IReadOnlyList<Field> Fields, double Turn)
{
    public static readonly QsoKind
        Contact = new("One contact", "A station calls CQ. Answer, exchange a report and your name, and say goodbye.",
            1, [Field.Call, Field.Report, Field.Name, Field.Place], 3),
        Contest = new("Contest", "Call CQ and work five stations. Each sends its callsign, then a report and a number.",
            5, [Field.Call, Field.Number], 1.8),
        Pileup = new("Pile-up", "Call CQ and four stations answer at once. Pick them out one at a time and note their state.",
            4, [Field.Call, Field.State], 1.8);

    public static readonly IReadOnlyList<QsoKind> All = [Contact, Contest, Pileup];
}

/// <summary>A made-up station. `Report` is the one it gives, and `Number` what it sends in a contest.</summary>
public sealed partial record Other(string Call, string Name, string Place, string Report, string Number, string State)
{
    // How it sounds: its pitch beside the user's, its share of the chosen speed, how loud and how late.
    public double Hz { get; init; }
    public double Pace { get; init; } = 1;
    public double Level { get; init; } = 1;
    public double Late { get; init; }

    public string this[Field field] => field switch
    {
        Field.Call => Call,
        Field.Report => Report,
        Field.Name => Name,
        Field.Place => Place,
        Field.Number => Number,
        _ => State,
    };

    public bool IsRight(Field field, string value) => Tidy(field, value) == Tidy(field, this[field]);

    /// <summary>As it counts: 5NN is 599, and 012 is 12.</summary>
    private static string Tidy(Field field, string value)
    {
        var clean = string.Concat(value.ToUpperInvariant().Where(x => !char.IsWhiteSpace(x)));
        if (field is not (Field.Report or Field.Number)) return clean;
        return Zeros().Replace(clean.Replace('N', '9').Replace('T', '0').Replace('O', '0'), "");
    }

    [GeneratedRegex("^0+(?=.)")]
    private static partial Regex Zeros();
}

/// <summary>Something sent by a station, or by the user if there is no station.</summary>
public sealed record Over(int? From, string Text);

/// <summary>What the stations wait for.</summary>
public enum QsoStep { Cq, Call, Report, End, Done }

/// <summary>A contact so far. The same as src/contact/contact.ts.</summary>
public sealed partial record Qso(QsoKind Kind, string Me, IReadOnlyList<Other> Others, QsoStep Step)
{
    public sealed record Reply(Qso Qso, IReadOnlyList<Over> Overs);

    private static readonly IReadOnlyList<string> Names = Lists.Words(
        """
        JOHN BOB BILL JIM MIKE DAVE TOM STEVE PAUL MARK PETER HANS UWE JAN LARS OLE SVEN IVAN ALEX NICK JOSE LUIS MARIO
        PIERRE KEN ANNA MARIA SUE MARY JANE LINDA EVA RON DON RAY JOE JACK GARY KEVIN BRIAN ERIC DAN ED AL SAM MAX LEO FRED
        FRANK KARL
        """);

    private static readonly IReadOnlyList<(string[] Prefixes, string[] Places)> Homes =
    [
        .. new[]
        {
            ("W K N KB KD WA AB", "BOSTON CHICAGO DALLAS DENVER SEATTLE MIAMI ATLANTA RENO OMAHA TULSA"),
            ("G M0 2E0 G4", "LONDON LEEDS YORK BRISTOL KENT DEVON"),
            ("DL DK DJ", "BERLIN HAMBURG BONN DRESDEN ULM"),
            ("F", "PARIS LYON NICE LILLE"),
            ("I IK IZ", "ROME MILANO TORINO BARI"),
            ("EA", "MADRID VIGO SEVILLA"),
            ("SM", "MALMO STOCKHOLM"),
            ("OH", "TURKU OULU"),
            ("PA", "UTRECHT BREDA"),
            ("OK", "PRAGUE BRNO"),
            ("VE", "TORONTO OTTAWA CALGARY"),
            ("JA", "TOKYO OSAKA KYOTO"),
            ("VK", "SYDNEY PERTH BRISBANE"),
            ("ZL", "AUCKLAND"),
        }.Select(x => (Lists.Words(x.Item1), Lists.Words(x.Item2))),
    ];

    /// <summary>States by the number in a callsign.</summary>
    private static readonly IReadOnlyList<string[]> States =
    [
        .. new[] { "CO MN IA", "MA ME CT", "NY NJ", "PA MD", "VA NC GA FL", "TX OK LA", "CA", "WA OR AZ", "MI OH WV", "IL IN WI" }.Select(Lists.Words),
    ];

    private static readonly double[] Offsets = [-170, 130, -60, 230];

    /// <summary>The station in contact, if there is one.</summary>
    public int? Current { get; init; }

    /// <summary>The stations worked, in order.</summary>
    public IReadOnlyList<int> Worked { get; init; } = [];

    /// <summary>What was sent last, for sending it again.</summary>
    public IReadOnlyList<Over> Last { get; init; } = [];

    /// <summary>Characters of callsigns that the user sent correctly.</summary>
    public int Sent { get; init; }

    /// <summary>How many times they were asked to slow down.</summary>
    public int Slower { get; init; }

    public bool Done => Step == QsoStep.Done;
    private List<int> Waiting => [.. Enumerable.Range(0, Others.Count).Except(Worked)];
    private Reply Same => new(this, Last);
    private Reply Nothing => new(this, []);

    private static bool WantsAgain(string text) => Again().IsMatch(text);

    /// <summary>Without spaces, as those are where most sending goes wrong.</summary>
    private static string Squash(string text) => Extra().Replace(text, "");

    private static int Distance(string a, string b)
    {
        var row = Enumerable.Range(0, b.Length + 1).ToArray();
        for (var i = 1; i <= a.Length; i++)
        {
            var next = new int[b.Length + 1];
            next[0] = i;
            for (var j = 1; j <= b.Length; j++)
                next[j] = Math.Min(Math.Min(row[j], next[j - 1]) + 1, row[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
            row = next;
        }
        return row[b.Length];
    }

    /// <summary>Whether the last word hands over, so there is no need to wait.</summary>
    public static bool HandsOver(string text)
    {
        var words = Lists.Words(text);
        if (words.Length == 0) return false;
        var last = words[^1];
        if (last is "<KN>" or "<SK>" or "<AR>" or "<BK>" || last.EndsWith('?')) return true;
        // A lone K can also be the start of a callsign.
        return words.Length > 1 && last is ("K" or "KN" or "BK" or "TU") && words[^2] is not ("DE" or "K");
    }

    private Reply Say(params IReadOnlyList<Over> overs) => new(this with { Last = overs }, overs);

    /// <summary>From one station, without changing what is sent again.</summary>
    private Reply Aside(int from, string text) => new(this, [new Over(from, text)]);

    /// <summary>Those who still want a contact call: the next one in a contest, or all at once.</summary>
    private Reply Calling()
    {
        var waiting = Waiting;
        if (waiting.Count == 0) return new(this with { Step = QsoStep.Done, Current = null, Last = [] }, []);
        var now = Kind == QsoKind.Contest ? waiting.Take(1) : waiting;
        return (this with { Step = QsoStep.Call, Current = null }).Say([.. now.Select(x => new Over(x, Others[x].Call))]);
    }

    /// <summary>What the other stations send after the user has sent a text.</summary>
    public Reply Respond(string text)
    {
        var said = Squash(text);
        if (said.Length == 0 && !text.Contains('?')) return Nothing;
        if (said.Contains("QRS") && Last.Count > 0) return new(this with { Slower = Math.Min(3, Slower + 1) }, Last);
        return Kind == QsoKind.Contact ? InContact(text, said) : CalledBy(text, said);
    }

    private Reply InContact(string text, string said)
    {
        var o = Others[0];
        var over = $"{Me} DE {o.Call}";
        // Without the callsigns, whose digits could look like a report.
        var rest = said.Replace(Me, " ").Replace(o.Call, " ");
        var hasReport = Report().IsMatch(rest);
        switch (Step)
        {
            case QsoStep.Call:
                if (said.Contains(Me))
                {
                    return (this with { Step = QsoStep.Report, Sent = Sent + Me.Length + (said.Contains(o.Call) ? o.Call.Length : 0) }).Say(new Over(0,
                        $"{over} R TNX FER CALL <BT> UR RST {o.Report} {o.Report} <BT> NAME {o.Name} {o.Name} <BT> QTH {o.Place} {o.Place} <BT> HW? {over} K"));
                }
                return WantsAgain(text) || said.Length < 3 ? Same : Aside(0, $"PSE UR CALL AGN? DE {o.Call} K");
            case QsoStep.Report:
                if (!hasReport && WantsAgain(text))
                {
                    var parts = new[]
                    {
                        ("NAME|NM|OP", $"NAME {o.Name} {o.Name}"),
                        ("QTH|PLACE", $"QTH {o.Place} {o.Place}"),
                        ("RST|RPRT", $"RST {o.Report} {o.Report}"),
                        ("CALL", $"CALL {o.Call} {o.Call}"),
                    }.Where(x => Regex.IsMatch(rest, x.Item1)).Select(x => x.Item2).ToList();
                    return parts.Count == 0 ? Same : Aside(0, $"R {string.Join(" <BT> ", parts)} K");
                }
                if (!hasReport) return Aside(0, "R UR RST? MY RST? K");
                var name = OwnName().Match(text) is { Success: true } found ? found.Groups[1].Value : "OM";
                return (this with { Step = QsoStep.End }).Say(new Over(0, $"R R FB {name} TNX FER QSO <BT> 73 ES GL <AR> {over} <SK>"));
            case QsoStep.End:
                return WantsAgain(text) ? Same : (this with { Step = QsoStep.Done, Worked = [0] }).Say(new Over(0, "E E"));
            default:
                return Nothing;
        }
    }

    private Reply CalledBy(string text, string said)
    {
        var contest = Kind == QsoKind.Contest;
        switch (Step)
        {
            case QsoStep.Cq:
                return Calling();
            case QsoStep.Call:
                var waiting = Waiting;
                if (waiting.Cast<int?>().FirstOrDefault(x => said.Contains(Others[x!.Value].Call)) is { } found)
                {
                    var o = Others[found];
                    var reported = Report().IsMatch(said.Replace(o.Call, " ").Replace(Me, " "));
                    // The callsign without a report yet.
                    if (!reported) return Say(new Over(found, contest ? "RR NR?" : "R R UR RST? K"));
                    return (this with { Current = found, Step = QsoStep.Report, Sent = Sent + o.Call.Length })
                        .Say(new Over(found, contest ? $"R 5NN {o.Number}" : $"R R UR 5NN 5NN {o.State} {o.State} K"));
                }
                // Part of a callsign, or one with a mistake in it.
                var parts = NotCalls().Split(Signal().Replace(text, " ")).Where(x => x.Length > 1 && !Usual().IsMatch(x)).ToList();
                var meant = waiting.Where(i => parts.Any(x => Others[i].Call.Contains(x) || (x.Length > 3 && Distance(x, Others[i].Call) < 2))).ToList();
                return meant.Count == 0 ? Calling() : Say([.. meant.Select(x => new Over(x, $"{Others[x].Call} {Others[x].Call}"))]);
            case QsoStep.Report:
                var at = Current!.Value;
                if (WantsAgain(text) && !Ending().IsMatch(said))
                {
                    var sent = contest ? Others[at].Number : Others[at].State;
                    return Aside(at, $"{sent} {sent}");
                }
                return (this with { Worked = [.. Worked, at] }).Calling();
            default:
                return Nothing;
        }
    }

    /// <summary>What to send next, without giving away what the other station sent.</summary>
    public string Hint => Step switch
    {
        QsoStep.Cq => Kind == QsoKind.Contest ? $"CQ TEST DE {Me} K" : $"CQ CQ DE {Me} K",
        QsoStep.Call => Kind == QsoKind.Contact ? $"(their call) DE {Me} K"
            : Kind == QsoKind.Contest ? $"(their call) 5NN {Worked.Count + 1:000}" : "(one call) 5NN",
        QsoStep.Report => Kind == QsoKind.Contact ? "R UR RST 599 NAME (your name) K" : "TU",
        QsoStep.End => "TU 73 <SK>",
        _ => "",
    };

    public string Tip => Kind == QsoKind.Contact ? "Send AGN? to hear it again, or QRS for slower."
        : Kind == QsoKind.Contest ? "Send ? to hear it again." : "If you only copied part of a call, send that part and ?";

    /// <summary>Characters of what the user wrote down that are right.</summary>
    public int Copied(IReadOnlyList<IReadOnlyDictionary<Field, string>> entries) => Worked.Select((i, row) =>
        Kind.Fields.Sum(x => Others[i].IsRight(x, entries[row].GetValueOrDefault(x, "")) ? Others[i][x].Length : 0)).Sum();

    private static Other MakeOther(QsoKind kind, Random random)
    {
        // Several at once are from one country, as they usually are for a park.
        var (prefixes, places) = kind == QsoKind.Pileup || random.NextDouble() < 0.4 ? Homes[0] : random.Pick(Homes);
        var prefix = random.Pick(prefixes);
        var digit = char.IsAsciiDigit(prefix[^1]) ? "" : $"{random.Next(10)}";
        var call = prefix + digit + string.Concat(Enumerable.Range(0, random.NextDouble() < 0.35 ? 2 : 3).Select(_ => Morse.Letters[random.Next(26)]));
        return new Other(
            call,
            random.Pick(Names),
            random.Pick(places),
            $"5{random.Pick([5, 6, 7, 7, 8, 9, 9])}9",
            (1 + (int)(Math.Pow(random.NextDouble(), 2) * 900)).ToString("000", CultureInfo.InvariantCulture),
            random.Pick(States[call.First(char.IsAsciiDigit) - '0']))
        {
            Pace = kind == QsoKind.Contact ? 1 : 0.9 + random.NextDouble() * 0.25,
        };
    }

    public static Reply Begin(QsoKind kind, string me, Random? random = null)
    {
        random ??= Random.Shared;
        var others = new List<Other>();
        while (others.Count < kind.Count)
        {
            var other = MakeOther(kind, random);
            if (others.Select(x => x.Call).Append(me).Any(x => Distance(x, other.Call) < 3)) continue;
            others.Add(kind != QsoKind.Pileup ? other : other with
            {
                Hz = Offsets[others.Count],
                Level = 0.55 + random.NextDouble() * 0.45,
                Late = random.NextDouble() * 1.5,
            });
        }
        // In the first kind someone else calls CQ.
        if (kind != QsoKind.Contact) return new(new Qso(kind, me, others, QsoStep.Cq), []);
        return new Qso(kind, me, others, QsoStep.Call) { Current = 0 }.Say(new Over(0, $"CQ CQ CQ DE {others[0].Call} {others[0].Call} K"));
    }

    [GeneratedRegex(@"\?|AGN|RPT|QSM")]
    private static partial Regex Again();

    [GeneratedRegex("<[A-Z]+>|[^A-Z0-9/]")]
    private static partial Regex Extra();

    [GeneratedRegex("[1-5][1-9N][0-9NT]")]
    private static partial Regex Report();

    [GeneratedRegex(@"\b(?:NAME|NM|OP)\s+(?:IS\s+|HR\s+)*([A-Z]{2,12})\b")]
    private static partial Regex OwnName();

    [GeneratedRegex("<[A-Z]+>")]
    private static partial Regex Signal();

    [GeneratedRegex("[^A-Z0-9/]+")]
    private static partial Regex NotCalls();

    [GeneratedRegex("^(?:[1-5][1-9N][0-9NT]|AGN|RPT|PSE|CQ|DE|TEST|QRZ|TU|UR)$")]
    private static partial Regex Usual();

    [GeneratedRegex("TU|73|QRZ")]
    private static partial Regex Ending();
}
