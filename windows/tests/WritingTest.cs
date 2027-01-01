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
        Assert.Equal("CQ DE K1ABC", Writing.Corrected(" CQ DE K1ABC \n\nThe spaces were fixed."));
        Assert.Empty(Writing.Pieces(" ", 7));
        Assert.EndsWith("Text: CQ\nFixed:", Writing.Correcting("CQ").ReplaceLineEndings("\n"));
    }
}
