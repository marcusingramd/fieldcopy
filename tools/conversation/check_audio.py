"""Contacts written by hand, not by contacts.py, as sound for checking the whole decoder: python check_audio.py FOLDER"""

import json
import sys

import numpy as np

from audio import render

# Each line is a station and what it sends, with an optional pause before it.
CONTACTS = {
    # The usual first contact, a little apart in pitch.
    "first": (
        [dict(hz=600, wpm=18, level=0.2), dict(hz=655, wpm=16, level=0.12, jitter=0.05)],
        """0 CQ CQ CQ DE G3YWX G3YWX G3YWX K
1 G3YWX DE DL2ABC DL2ABC <KN>
0 DL2ABC DE G3YWX GE OM TNX FER CALL <BT> UR RST 579 579 <BT> NAME IS RICHARD RICHARD <BT> QTH IS SHEFFIELD SHEFFIELD <BT> HW CPY? DL2ABC DE G3YWX <KN>
1 G3YWX DE DL2ABC R R GE DR RICHARD ES TNX FER RPRT <BT> UR RST 559 559 WID QSB <BT> NAME HR IS STEFAN STEFAN <BT> QTH HANNOVER HANNOVER <BT> RIG IS ELECRAFT K3 PWR 100 W ANT DIPOLE <BT> SO HW? G3YWX DE DL2ABC <KN>
0 DL2ABC DE G3YWX R FB STEFAN <BT> RIG HR IC7300 ES ANT IS A VERTICAL IN THE GARDEN <BT> WX IS RAIN ES 8 C <BT> TNX FER NICE QSO HPE CUAGN 73 <AR> DL2ABC DE G3YWX <SK>
1 G3YWX DE DL2ABC OK RICHARD TNX QSO BEST 73 ES GL <SK> G3YWX DE DL2ABC TU E E
0 E E""",
    ),
    # Both on the same pitch, so only the text, the speed and the loudness tell them apart.
    "zerobeat": (
        [dict(hz=700, wpm=22, level=0.2), dict(hz=701, wpm=20, level=0.13)],
        """0 CQ CQ DE N7QR N7QR K
1 N7QR DE KB1HNZ KB1HNZ K
0 KB1HNZ DE N7QR GM TNX CALL UR 589 589 IN WA NAME WALT WALT HW? KB1HNZ DE N7QR K
1 R N7QR DE KB1HNZ FB WALT UR RST 569 569 NAME PEG PEG QTH CONCORD NH CONCORD NH BK
0 BK FB PEG GUD SIG INTO WA RIG HR IS OLD TS520 ES KEY IS A BUG FROM 1962 HI HI BK
1 BK R R NICE FIST WALT I RUN 5 W TO AN END FED WIRE HR COLD TODAY 12 F BK
0 BK WOW 5 W DOING FB JOB PEG BEEN LICENSED 51 YRS HR BK
1 BK CONGRATS I AM NEW HR ONLY 2 YRS MUST GO NOW TNX QSO 73 WALT <SK> N7QR DE KB1HNZ
0 TU PEG 73 GL <SK> KB1HNZ DE N7QR E E
1 E E""",
    ),
    # Working several from a hilltop, all at different pitches.
    "summit": (
        [dict(hz=620, wpm=20, level=0.12), dict(hz=560, wpm=22, level=0.2), dict(hz=668, wpm=18, level=0.09), dict(hz=605, wpm=24, level=0.2)],
        """0 CQ CQ SOTA DE OE5XYZ/P OE5XYZ/P K
1 HB9DAX HB9DAX
0 HB9DAX GA UR 559 559 REF OE/OO 012 BK
1 BK R GA UR 339 339 TU 73 BK
0 BK TU 73 QRZ? DE OE5XYZ/P K
2 F6HKL
0 F6HKL GA 579 579 BK
2 BK UR 449 449 GERARD 73 BK
0 R TU GERARD 73 QRZ? OE5XYZ/P
3 G4OBK G4OBK
2 E E
0 G4OBK GA PHIL 599 599 BK
3 BK GA UR 539 539 GL ON THE HILL 73 TU E E
0 TU 73 DE OE5XYZ/P QRT <SK> E E""",
    ),
    # A fast contest run at one speed.
    "contest": (
        [dict(hz=640, wpm=30, level=0.2, jitter=0), dict(hz=648, wpm=30, level=0.13, jitter=0), dict(hz=590, wpm=32, level=0.18, jitter=0), dict(hz=720, wpm=28, level=0.12, jitter=0)],
        """0 CQ TEST LY5W LY5W
1 SP7GIQ
0 SP7GIQ 5NN 412
1 TU 5NN 088
0 TU LY5W
2 K1ZZ
0 K1ZZ 5NN 413
2 5NN 1502
0 TU LY5W
3 9A1UN 9A1UN
0 9A1UN 5NN 414
3 R 5NN 377 377
0 TU LY5W TEST
0 CQ TEST LY5W LY5W""",
    ),
    # Uneven hand keying and noise.
    "straight": (
        [dict(hz=580, wpm=13, level=0.16, jitter=0.12, dah=3.4), dict(hz=560, wpm=15, level=0.2, jitter=0.1, dah=2.8)],
        """0 CQ CQ SKCC DE W4DUK W4DUK K
1 W4DUK DE VE3LJQ VE3LJQ K
0 VE3LJQ DE W4DUK GE OM UR RST 559 559 NC NC NAME CARL CARL SKCC 10441T HW? K
1 R R CARL TU UR 579 579 ON ON NAME DOUG DOUG NR 20118S <BT> KEY IS OLD J38 K
0 FB DOUG SOLID COPY HR <BT> USING A SPEED X KEY MY FATHERS KEY FROM THE NAVY <BT> VERY WARM HR TODAY 88 F K
1 THAT IS A NICE STORY CARL <BT> SNOW IS GONE HR AT LAST <BT> WILL LET U GO TNX QSO 73 <SK> DE VE3LJQ
0 TNX DOUG 73 <SK> W4DUK E E""",
    ),
}

if __name__ == "__main__":
    for k, (name, (stations, text)) in enumerate(CONTACTS.items()):
        for take, noise in enumerate([0.02, 0.07]):
            rng = np.random.default_rng(k * 10 + take)
            turns = []
            for line in text.split("\n"):
                who, said = line.strip().split(" ", 1)
                again = turns and turns[-1][0] == int(who)
                turns.append((int(who), said, 4.0 if again else 0.3 + rng.exponential(0.9)))
            sound, starts = render(turns, stations, rng, noise, fade=0.4 * take)
            sound.tofile(f"{sys.argv[1]}/{name}{take}.f32")
            with open(f"{sys.argv[1]}/{name}{take}.json", "w") as f:
                json.dump([dict(who=w, text=t, at=round(s, 2)) for (w, t, _), s in zip(turns, starts)], f)
