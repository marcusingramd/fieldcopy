using Fieldcopy.Core;
using Xunit;

namespace Fieldcopy.Tests;

public class WritingTest
{
    [Fact]
    public void MarksWhatWasCorrected()
    {
        Assert.Equal(
            [new("TNX ", false), new("FER ", true), new("CALL QTH ", false), new("BOSTON ", true), new("BOSTON", false)],
            Writing.Changes("TNX FE R CALL QTH BOSTPN BOSTON", "TNX FER CALL QTH BOSTON BOSTON"));
        Assert.Equal([new("CQ DE K1ABC K", false)], Writing.Changes("CQ DE K1ABC K", "CQ DE K1ABC K"));
    }

    [Fact]
    public void MarksCallsignsThatWereNotHeard()
    {
        const string Summary = "K1ABC (Bob) gave W2XYZ a report of 599, and\nK1ABD answered.";
        var runs = Writing.Unheard("W2XYZ DE K1ABC UR 599 NAME BOB", Summary);
        Assert.Equal(Summary, string.Concat(runs.Select(x => x.Text)));
        Assert.Equal("K1ABD ", Assert.Single(runs, x => x.Changed).Text);
    }

    [Fact]
    public void CutsBetweenWords()
    {
        Assert.Equal(["AAA BBB", "CCC"], Writing.Pieces("AAA BBB  CCC ", 7));
        Assert.Empty(Writing.Pieces(" ", 7));
        Assert.EndsWith("Text: CQ\nFixed:", Writing.Correcting("CQ").ReplaceLineEndings("\n"));
    }

    [Theory]
    [InlineData("TNX FE R CAL L DE N0A BC", "TNX FER CALL DE N0ABC\n\nThe spaces were fixed.", "TNX FER CALL DE N0ABC")]
    [InlineData("QTH BOSTPN BOSTON", "QTH BOSTON BOSTON", "QTH BOSTON BOSTON")]
    // It left out a part, made up another, and changed a report and an abbreviation.
    [InlineData("QTH LEED S PWR 100 W ANT DIPOL E HW?", "QTH LEEDS HW?", "QTH LEED S PWR 100 W ANT DIPOL E HW?")]
    [InlineData("DE K1ABC K", "DE K1ABC K NAME IS BOB", "DE K1ABC K")]
    [InlineData("UR 559 ES SRI QR M", "UR 599 ES SRM QRM", "UR 559 ES SRI QR M")]
    [InlineData("HW? K7X CQ", "HW? K7XY CQ", "HW? K7X CQ")]
    [InlineData("CQ CQ", "", "CQ CQ")]
    public void TakesOnlySmallCorrections(string decoded, string answer, string expected) => Assert.Equal(expected, Writing.Corrected(decoded, answer));
}
