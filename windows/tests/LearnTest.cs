using System.Text;
using System.Text.Json;
using Fieldcopy.Core;
using Xunit;
using Length = Fieldcopy.Core.Length;
using Range = System.Range;

namespace Fieldcopy.Tests;

/// <summary>The same as the tests of the Android app and the site.</summary>
public class LearnTest
{
    private static readonly Progress Able = new() { Experience = Experience.Alphabet };

    private static Progress Play(Lesson lesson, Progress progress, bool silent = false, Func<int, bool>? right = null)
    {
        for (var asked = 0; lesson.Step is { } x; lesson.Advance())
        {
            if (x.Teach) continue;
            var wrong = lesson.Track == Track.Codes ? x.Choices!.First(c => c != x.Answer) : "#";
            progress = lesson.Respond(right?.Invoke(asked++) == false ? wrong : x.Answer, silent)!(progress);
        }
        return progress.Scored(lesson.Track, lesson.Level, lesson.Score);
    }

    [Fact]
    public void WritesAndReadsMorse()
    {
        Assert.Equal("... --- ... / . -", Morse.Encode(" sos  et "));
        Assert.Equal("SOS ET", Morse.Decode("... --- ... / . -"));
        Assert.Equal("A\uFFFD", Morse.Decode("·– ......."));
        Assert.Equal([".-.-."], Morse.Signals("<AR>"));
        Assert.Equal(Morse.All.Length, Morse.All.Select(Morse.CodeOf).Distinct().Count());
    }

    [Fact]
    public void LevelsHoldEverything()
    {
        foreach (var order in Enum.GetValues<Order>()) Assert.Equal(Morse.All.Order(), Progress.Levels(order).SelectMany(x => x).Distinct().Order());
        Assert.Equal(CodeGroup.Codes, CodeLevel.All.SelectMany(x => x.Items));
        Assert.Equal((13, 16, 40), (CodeGroup.All[0].Items.Count, CodeGroup.All[1].Items.Count, CodeGroup.All[2].Items.Count));
        Assert.All(CodeLevel.All, x => Assert.InRange(x.Items.Count, 3, 4));
    }

    [Fact]
    public void TimesTones()
    {
        // PARIS and the gap after it take three seconds at 20 WPM.
        var spans = new SoundSettings { EffectiveWpm = 20 }.Spans("PARIS PARIS", 0);
        Assert.Equal(3, spans[spans.Count / 2].From, 6);
        var slow = new SoundSettings().Spans("PARIS PARIS", 0);
        Assert.Equal(6, slow[slow.Count / 2].From, 6);
        Assert.Equal(spans[0].To, slow[0].To, 9);
        Assert.Equal(0.06, new SoundSettings().Duration("E"), 9);
    }

    [Fact]
    public async Task PlaysToTheEnd()
    {
        var speaker = new Speaker(x => x());
        var settings = new SoundSettings { Wpm = 40, EffectiveWpm = 40, Volume = 0 };
        var ended = new TaskCompletionSource();
        speaker.Play("E", settings, () => Assert.Fail("It was interrupted"));
        speaker.Play("T", settings, ended.SetResult);
        await ended.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
    }

    [Fact]
    public void LessonsTeachThenAsk()
    {
        var lesson = new Lesson(Track.Simple, 0, new(), new(1));
        Assert.Equal(("E", true), (lesson.Step!.Id, lesson.Step.Teach));
        lesson.Advance();
        Assert.Equal("T", lesson.Step!.Id);
        var done = Play(new(Track.Simple, 0, new(), new(1)), new());
        Assert.Equal(1, done.Scores.Simple[0]);
        Assert.True(done.IsMastered('E') && done.IsMastered('T'));
        Assert.True(done.IsUnlocked(Order.Simple, 1) && !done.IsUnlocked(Order.Simple, 2));
        // Nothing to teach the second time.
        Assert.False(new Lesson(Track.Simple, 0, done, new(1)).Step!.Teach);
    }

    [Fact]
    public void MissesComeBackAndTheBarStays()
    {
        var lesson = new Lesson(Track.Koch, 0, new(), new(2));
        lesson.Advance();
        lesson.Advance();
        var asked = lesson.Step!.Id;
        lesson.Respond(asked == "K" ? "M" : "K", false);
        Assert.True(lesson.Wrong);
        Assert.Equal(0, lesson.Position);
        Assert.Null(lesson.Respond(asked, false));
        var failed = new Lesson(Track.Koch, 0, new(), new(2));
        Play(failed, new(), right: x => x % 4 != 0);
        Assert.Equal(failed.Total, failed.Position);
        Assert.False(failed.Passed);
    }

    [Fact]
    public void SilentAnswersDoNotCount()
    {
        var done = Play(new(Track.Simple, 0, new(), new(1)), new(), silent: true);
        Assert.Equal(["E", "T"], done.Chars.Keys.Order());
        Assert.Equal(0, done.Mastered);
    }

    [Fact]
    public void TeachesCodes()
    {
        var lesson = new Lesson(Track.Codes, 1, new(), new(3));
        Assert.Equal("Prosigns level 2", lesson.Name);
        var done = Play(lesson, new());
        Assert.True(done.IsCodeLevelDone(1));
        Assert.True(CodeLevel.All[1].Items.All(done.IsLearned));
        for (var seed = 0; seed <= 20; seed++)
        {
            var x = new Lesson(Track.Codes, 4, new(), new(seed));
            while (x.Step?.Teach == true) x.Advance();
            Assert.Equal(4, x.Step!.Choices!.Distinct().Count());
            Assert.Contains(x.Step.Answer, x.Step.Choices!);
        }
    }

    [Fact]
    public void MakesWords()
    {
        Assert.Equal([true, false, true], Copying.Compare("CAT", "CT"));
        Assert.Equal(1, Copying.Copied("CAT", "CAXX"));
        var fresh = new Progress { Experience = Experience.New };
        Assert.True(Copying.Build(fresh, CopyKind.Words, new(1)).All(x => x.All(c => c is 'E' or 'T')));
        Assert.Equal(Copying.Round, Copying.Build(Able, CopyKind.Words, new(1)).Distinct().Count());
        Assert.All(Copying.Build(Able, CopyKind.Callsigns, new(1)), x => Assert.Matches("^[A-Z0-9]+[0-9][A-Z]{2,3}$", x));
    }

    [Fact]
    public void WordCopyScores()
    {
        var round = new CopyRound(CopyKind.Words, Able, 10, new(4));
        var (expected, asked) = (0.0, 0);
        for (; round.Word is { } word; asked++, round.Advance())
        {
            if (asked == 1) round.HearAgain();
            foreach (var c in asked == 0 ? "#" : word) round.Add(c);
            if (asked is not (0 or 4)) expected += word.Length * Math.Log2(26) / (asked == 1 ? 2 : 1);
            round.Submit(false);
        }
        // The missed one came back after three others, without points.
        Assert.Equal(Copying.Round + 1, asked);
        Assert.Equal(Copying.Round - 1, round.Right);
        Assert.Equal(expected, round.Points, 6);
    }

    [Fact]
    public void SpeedSettles()
    {
        Assert.Equal((14, 13, 10), (Copying.NextSpeed(12, [true, true]), Copying.NextSpeed(12, [false, true]), Copying.NextSpeed(12, [true, false])));
        Assert.Equal(new BestSpeed(12, 36), Copying.Better(new(20, 2), new(12, 36)));
        var round = new SpeedRound(Able, 10, new(5));
        for (var i = 0; i < Copying.SpeedRound; i++)
        {
            if (round.Speed <= 15) foreach (var c in round.Word!) round.Add(c);
            round.Submit(false);
            round.Advance();
        }
        Assert.Null(round.Word);
        Assert.InRange(round.Reached, 14, 16);
    }

    [Fact]
    public void SignalsFall()
    {
        var folder = Directory.CreateTempSubdirectory();
        var study = new Study(folder.FullName);
        study.Change(_ => Able);
        var heard = new List<Falling>();
        var game = new FallingGame(study, () => new(), heard.Add, new(6));
        for (var i = 0; i < 20; i++) game.Tick(0.05);
        Assert.Single(heard);
        Assert.Equal(heard[0].Id, game.Respond(heard[0].Char)!.Id);
        Assert.Equal(Copying.Worth(36, 10), game.Points, 9);
        Assert.Equal(1, study.Current.Chars[$"{heard[0].Char}"].Correct);
        // Nothing falls, so a key costs nothing.
        game.Respond('E');
        Assert.Equal(5, game.Lives);
        for (var i = 0; i < 4000; i++) game.Tick(0.05);
        Assert.True(game.Over);
        Assert.NotEmpty(game.Missed);
        // It is there the next time.
        Assert.Equal(study.Current.Chars.Count, new Study(folder.FullName).Current.Chars.Count);
        folder.Delete(true);
    }

    [Fact]
    public void ReadsWhatTheSiteSaves()
    {
        const string text = """
            {"experience":"alphabet","mode":"koch","chars":{"K":{"seen":9,"correct":9,"recent":"111111111"},
            "~":{"seen":1,"correct":1,"recent":"1"}},"codes":{},"scores":{"simple":{"0":0.95},"koch":{},"codes":{}},
            "points":{"falling":120,"words":0,"callsigns":0,"keyedCharacters":0,"keyedWords":0,"contact":0,"contest":0,
            "pileup":0},"speed":{"wpm":18,"characters":36}}
            """;
        var folder = Directory.CreateTempSubdirectory();
        File.WriteAllText(Path.Combine(folder.FullName, "progress.json"), text);
        var study = new Study(folder.FullName);
        Assert.Equal((Order.Koch, 120, 18), (study.Current.Mode, study.Current.Points.Falling, study.Current.Speed.Wpm));
        Assert.Equal(["K"], study.Current.Chars.Keys);
        Assert.True(study.Current.IsMastered('K') && study.Current.IsDone(Order.Simple, 0));
        study.Change(x => x);
        using var kept = JsonDocument.Parse(File.ReadAllText(Path.Combine(folder.FullName, "progress.json")));
        Assert.Equal(0.95, kept.RootElement.GetProperty("scores").GetProperty("simple").GetProperty("0").GetDouble());
        Assert.Equal("alphabet", kept.RootElement.GetProperty("experience").GetString());
        folder.Delete(true);
    }

    /// <summary>Time that only passes when told to.</summary>
    private sealed class Hands : IClock, IKeyed, ITone
    {
        private sealed record Alarm(double At, Action Action);

        private readonly List<Alarm> alarms = [];
        public readonly KeyingSettings Keying;
        public readonly Keyer Keyer;
        public readonly StringBuilder Text = new();
        public Timing Timing = new();

        public Hands(KeyType type)
        {
            Keying = new() { Type = type, Wpm = 20 };
            Keyer = new(this, () => Keying, this, this);
        }

        public double Now { get; private set; } = 1;

        public Action After(double seconds, Action action)
        {
            var alarm = new Alarm(Now + seconds, action);
            alarms.Add(alarm);
            return () => alarms.Remove(alarm);
        }

        public void Pass(double seconds)
        {
            var until = Now + seconds;
            while (alarms.Where(x => x.At <= until).MinBy(x => x.At) is { } next)
            {
                alarms.Remove(next);
                Now = next.At;
                next.Action();
            }
            Now = until;
        }

        public void OnSignal(string code, bool on) { }
        public void OnChar(string code, IReadOnlyList<Mark> marks) => Text.Append(KeyedItem.Text([KeyedItem.Read(code)]));
        public void OnWord() => Text.Append(' ');
        public void OnLength(Length kind, double seconds) => Timing = Timing.Add(kind, seconds, Keying.DitLength);
        public bool IsUnfinished(string code) => false;
        public void Down(bool on) { }
        public void Pulse(double seconds) { }
    }

    [Fact]
    public void ReadsAStraightKey()
    {
        var hands = new Hands(KeyType.Straight);
        foreach (var word in new[] { "PARIS", "<BT>", "73" })
        {
            foreach (var code in Morse.Signals(word))
            {
                foreach (var x in code)
                {
                    hands.Keyer.Press(Lever.Straight);
                    hands.Pass(x == '-' ? 0.18 : 0.06);
                    hands.Keyer.Release(Lever.Straight);
                    hands.Pass(0.06);
                }
                hands.Pass(0.12);
            }
            hands.Pass(0.24);
        }
        hands.Pass(1);
        Assert.Equal("PARIS <BT> 73 ", hands.Text.ToString());
        Assert.Equal(20, hands.Timing.Wpm!.Value, 0.1);
        Assert.Equal(0.42, hands.Timing.Typical(Length.Word)!.Value, 0.001);
    }

    [Fact]
    public void ReadsPaddles()
    {
        var hands = new Hands(KeyType.Paddles);
        // Squeezed, they alternate: C.
        hands.Keyer.Press(Lever.Dah);
        hands.Pass(0.01);
        hands.Keyer.Press(Lever.Dit);
        hands.Pass(0.55);
        hands.Keyer.Release(Lever.Dah);
        hands.Keyer.Release(Lever.Dit);
        hands.Pass(0.25);
        // Held, it repeats: S.
        hands.Keyer.Press(Lever.Dit);
        hands.Pass(0.25);
        hands.Keyer.Release(Lever.Dit);
        hands.Pass(1);
        Assert.Equal("CS ", hands.Text.ToString());
    }

    [Fact]
    public void KeyingScores()
    {
        var round = new KeyingRound(KeyingMode.Characters, Able, () => new(), new(7));
        round.OnChar("........", []);
        Assert.Equal("........", round.Mistake);
        while (!round.Over)
        {
            round.OnChar(Morse.CodeOf(round.Prompt![0]), []);
            Assert.True(round.Complete);
            round.Advance();
        }
        Assert.Equal(95, round.Percent);
        Assert.Equal(19 * Copying.Worth(36, 12), round.Points, 0.5);
    }

    private static Qso.Reply Run(Qso qso, params string[] texts) => texts.Aggregate(new Qso.Reply(qso, []), (r, x) => r.Qso.Respond(x));

    [Fact]
    public void OneContact()
    {
        var (qso, overs) = Qso.Begin(QsoKind.Contact, "K1XYZ", new(5));
        var o = qso.Others[0];
        Assert.Contains($"DE {o.Call}", overs[0].Text);
        // Spaces in the wrong places don't matter.
        var first = Run(qso, $"{o.Call} DE K1 XY Z K");
        Assert.Contains($"NAME {o.Name}", first.Overs[0].Text);
        Assert.Equal($"R NAME {o.Name} {o.Name} K", Run(first.Qso, "NAME?").Overs[0].Text);
        Assert.Equal(first.Overs, Run(first.Qso, "AGN?").Overs);
        Assert.Equal(1, Run(first.Qso, "QRS").Qso.Slower);
        Assert.Contains("RST?", Run(first.Qso, "TNX NAME TOM").Overs[0].Text);
        var second = Run(first.Qso, "R UR RST 5NN NAME TOM HW? K");
        Assert.Contains("FB TOM", second.Overs[0].Text);
        var end = Run(second.Qso, "73").Qso;
        Assert.True(end.Done);
        Assert.Equal([0], end.Worked);
        Assert.Contains("PSE UR CALL", Run(qso, "K1XYA K").Overs[0].Text);
    }

    [Fact]
    public void Contest()
    {
        var qso = Run(Qso.Begin(QsoKind.Contest, "K1XYZ", new(9)).Qso, "CQ TEST DE K1XYZ").Qso;
        for (var i = 0; i < 5; i++)
        {
            var o = qso.Others[i];
            Assert.Equal([new Over(i, o.Call)], qso.Last);
            var reply = Run(qso, $"{o.Call} 5NN 001");
            Assert.Contains(o.Number, reply.Overs[0].Text);
            qso = Run(reply.Qso, "TU").Qso;
        }
        Assert.True(qso.Done);
        Assert.Equal([0, 1, 2, 3, 4], qso.Worked);
        Assert.Equal(qso.Others.Sum(x => x.Call.Length + 3),
            qso.Copied([.. qso.Others.Select(x => new Dictionary<Field, string> { [Field.Call] = x.Call, [Field.Number] = x.Number })]));
    }

    [Fact]
    public void Pileup()
    {
        var start = Run(Qso.Begin(QsoKind.Pileup, "K1XYZ", new(3)).Qso, "CQ DE K1XYZ K");
        Assert.Equal(4, start.Overs.Count);
        var call = start.Qso.Others[2].Call;
        var some = Run(start.Qso, $"{call[^3..]}?").Overs.Select(x => x.From).ToList();
        Assert.Contains(2, some);
        Assert.True(some.Count < 4);
        var qso = Run(start.Qso, $"{call} 5NN", "TU").Qso;
        Assert.Equal([2], qso.Worked);
        Assert.Equal(3, qso.Last.Count);
        var other = qso.Others[0] with { Report = "599", Number = "023" };
        Assert.True(other.IsRight(Field.Report, "5nn") && other.IsRight(Field.Number, "23"));
    }

    [Fact]
    public void KnowsWhoseTurnItIs()
    {
        Assert.Equal([true, true, true, false], new[] { "W1AB DE K1XY K", "UR 599 <KN>", "AGN?", "TU" }.Select(Qso.HandsOver));
        Assert.Equal([false, false, false, false], new[] { "K", "W1AB DE K", "UR RST", "" }.Select(Qso.HandsOver));
    }

    [Fact]
    public void ReadsTokens()
    {
        Assert.Equal(new Token(1, "-.-."), Token.At("cq", 0, false));
        Assert.Equal(new Token(2, ""), Token.At("A  B", 1, false));
        Assert.Equal(new Token(4, "...-.-", true), Token.At("<sk>", 0, false));
        // It may become BT, which is one signal.
        Assert.Null(Token.At("B", 0, false));
        Assert.Equal(new Token(1, "-..."), Token.At("B", 0, true));
        Assert.Equal(new Token(2, "-...-", true), Token.At("BT ", 0, false));
        Assert.Null(Token.At("<A", 0, true));
        Assert.Equal(new Token(1, null), Token.At("#", 0, true));
        Assert.Equal([new Range(3, 5)], Token.Prosigns("CQ BT AS", 0));
    }

    [Fact]
    public void SendsWhileTyping()
    {
        var hands = new Hands(KeyType.Straight);
        var sent = new List<(string Code, double At)>();
        var sender = new Sender(hands, () => hands.Keying, (code, _, after) =>
        {
            sent.Add((code, hands.Now + after));
            return () => { };
        });
        sender.Type("e");
        sender.Type("et");
        hands.Pass(0.1);
        // E is on its way, so it stays.
        Assert.False(sender.Type("at"));
        Assert.Equal("et", sender.Text);
        sender.Type("et i");
        hands.Pass(3);
        Assert.Equal([".", "-", ".."], sent.Select(x => x.Code));
        // Dits of 0.06 s: a letter gap of 3 after a dit, and a word gap of 7 after a dah.
        Assert.Equal(0.24, sent[1].At - sent[0].At, 6);
        Assert.Equal(0.60, sent[2].At - sent[1].At, 6);
        Assert.Equal(("", 4), (sender.Signal, sender.Start));
        sender.Pause(true);
        sender.Restart();
        hands.Pass(3);
        Assert.Equal(6, sent.Count);
    }
}
