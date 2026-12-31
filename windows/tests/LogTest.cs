using Fieldcopy.Core;
using Xunit;

namespace Fieldcopy.Tests;

/// <summary>The same as tests/log.test.ts.</summary>
public class LogTest
{
    private int n;
    private string Id() => $"{n++}";
    private static long At(string text) => DateTimeOffset.Parse(text).ToUnixTimeMilliseconds();

    private Contact Contact() => new()
    {
        Id = Id(), Time = At("2026-12-30T14:05:09Z"), Call = "W1ABC", Khz = 14060, Band = "20 m", Mode = "CW", Sent = "599",
        Received = "579", Station = "K1XYZ",
    };

    private static readonly Activation Park = new()
    {
        Id = "p", Programme = Programme.Pota, References = ["US-0001", "US-4567"], Station = "K1XYZ/P", From = At("2026-12-30T14:00:00Z"),
    };

    [Fact]
    public void ReadsWhatIsTyped()
    {
        Assert.Equal([14060.0, 7035.5, null], new[] { "14.060", "7035.5", "x" }.Select(Contacts.ReadFrequency));
        Assert.Equal(["US-0001", "US-4567"], Contacts.ReadReferences(Programme.Pota, "us-0001, us-4567")!);
        Assert.Null(Contacts.ReadReferences(Programme.Pota, "W4C/WM-001"));
        Assert.Equal(["W4C/WM-001"], Contacts.ReadReferences(Programme.Sota, "w4c/wm-001")!);
        Assert.Equal([true, true, false, false, false], new[] { "W1ABC", "EA8/DL1ABC/P", "HELLO", "123", "W1/" }.Select(Contacts.IsCallsign));
        Assert.Equal(["DL1ABC", "W1ABC", "G4X"], new[] { "EA8/DL1ABC/P", "W1ABC/7", "G4X" }.Select(Contacts.BaseCall));
        Assert.Equal(["14.060", "7.0355"], new[] { 14060, 7035.5 }.Select(Contacts.ShowFrequency));
        Assert.Equal(At("2026-12-30T14:05:00Z"), Utc.Read("2026-12-30 ", "14:05"));
        Assert.Null(Utc.Read("2026-13-30", "14:05"));
    }

    [Fact]
    public void CountsWhatAParkOrSummitNeeds()
    {
        Contact[] log =
        [
            Contact() with { Activation = "p" },
            Contact() with { Activation = "p" },
            Contact() with { Activation = "p", Band = "40 m" },
            Contact() with { Activation = "p", Reference = "US-0009" },
            Contact() with { Activation = "p", Time = At("2026-12-31T00:00:01Z") },
            Contact(),
        ];
        Assert.Equal(3, Contacts.Counted(Park, log, "2026-12-30"));
        Assert.Equal(1, Contacts.Counted(Park, log, "2026-12-31"));
        Assert.Equal(1, Contacts.Counted(Park with { Programme = Programme.Sota }, log, "2026-12-30"));
        Assert.Equal(log[0], Contacts.DuplicateOf(Contact() with { Activation = "p" }, log));
        Assert.Null(Contacts.DuplicateOf(Contact() with { Mode = "SSB" }, log));
    }

    [Fact]
    public void WritesAdifAndReadsItBack()
    {
        Contact[] log =
        [
            Contact() with { Activation = "p", Name = "José", Place = "Boston", Notes = "a <b:3> c", Reference = "US-0009" },
            Contact() with { Call = "F5ABC", Mode = "FT4", Khz = null, Band = "70 cm" },
        ];
        var text = Adif.Write(log, [Park]);
        Assert.Contains("<CALL:5>W1ABC <QSO_DATE:8>20261230 <TIME_ON:6>140509 <BAND:3>20m <FREQ:5>14.06 <MODE:2>CW", text);
        Assert.Contains("<MODE:4>MFSK <SUBMODE:3>FT4", text);
        var back = Adif.Read(text, Id);
        static Contact Bare(Contact c) => c with { Id = "", Activation = null, Name = c.Name.Replace("é", "e") };
        Assert.Equal(log.Select(Bare), back.Contacts.Select(Bare));
        Assert.Equal(Park.References, back.Activations[0].References);
        Assert.Equal(back.Activations[0].Id, back.Contacts[0].Activation);
        // A second time, there is nothing new.
        var (contacts, activations) = new Logbook { Contacts = log, Activations = [Park] }.Missing(back);
        Assert.Empty(contacts);
        Assert.Empty(activations);
        var none = new Logbook { Activations = [Park with { Station = "K1XYZ" }] }.Missing(back);
        Assert.Equal(["p", null], none.Contacts.Select(x => x.Activation));
    }

    [Fact]
    public void MakesAFileForOnePark()
    {
        var text = Adif.Write(Park, "US-4567", [Contact() with { Activation = "p" }, Contact()]);
        Assert.Equal(2, text.Split("<EOR>").Length);
        Assert.Contains("<MY_SIG:4>POTA <MY_SIG_INFO:7>US-4567", text);
        Assert.Equal("K1XYZ-P@US-4567-20261230.adi", Adif.FileName(Park, "US-4567"));
    }

    [Fact]
    public void LeavesOutWhatItCannotUse()
    {
        var read = Adif.Read("<CALL:4>W1AB<QSO_DATE:8>20200101<EOR> <QSO_DATE:8>20200101<EOR> <CALL:4>W1AB<QSO_DATE:8>20201399<EOR>", Id);
        Assert.Equal((1, 2), (read.Contacts.Count, read.Skipped));
    }

    [Fact]
    public void TellsCountries()
    {
        Assert.Equal(["Australia", null, null], new[] { "VK7WW", "K1ABC/MM", "HELLO" }.Select(Countries.Of));
        Assert.Equal(Countries.Of("EA8XYZ"), Countries.Of("EA8/DL1ABC"));
        Assert.Equal(Countries.Of("DL9XYZ"), Countries.Of("DL1ABC/P"));
        Assert.NotNull(Countries.Of("K1ABC"));
    }

    [Fact]
    public void KeepsTheLog()
    {
        var folder = Directory.CreateTempSubdirectory().FullName;
        var contact = Contact() with { Activation = "p" };
        using (var log = new Log(folder))
        {
            log.Put([contact, Contact() with { Call = "F5ABC" }], [Park]);
            log.Delete(log.Current.Contacts.First(x => x.Call == "F5ABC"));
            Assert.Equal("1 contact added. 1 already in the log.", log.Import(Adif.Write([contact, contact with { Call = "G4X" }], []))!.ToString());
            log.Delete(Park);
        }
        using var again = new Log(folder);
        SpinWait.SpinUntil(() => again.Current.Ready, 5000);
        Assert.Equal(["G4X", "W1ABC"], again.Current.Contacts.Select(x => x.Call).Order());
        Assert.Contains(contact with { Activation = null }, again.Current.Contacts);
        Assert.Empty(again.Current.Activations);
        // As the site saves it.
        using var file = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={folder}/log.db");
        file.Open();
        using var command = file.CreateCommand();
        command.CommandText = "SELECT value FROM contacts";
        Assert.Contains("\"khz\":14060,\"band\":\"20 m\"", (string)command.ExecuteScalar()!);
    }
}
