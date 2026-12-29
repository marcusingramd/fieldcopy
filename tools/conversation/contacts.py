"""Makes up Morse contacts. Each is a list of transmissions, and each part of the text knows what it is."""

import random

LABELS = ["other", "from", "to", "name", "place", "report"]
FROM, TO, NAME, PLACE, REPORT = 1, 2, 3, 4, 5

NAMES = """JOHN BOB BILL JIM MIKE DAVE TOM STEVE PAUL MARK PETER HANS KLAUS UWE JAN PIET LARS OLE SVEN IVAN YURI SERGE ALEX
NICK VLAD PAVEL JOSE JUAN LUIS CARLOS PEDRO MARIO LUIGI FRANCO GINO PIERRE JEAN ANDRE LUC MARCEL TOSHI KEN HIRO TARO AKI
ANNA MARIA SUE MARY JANE LINDA EVA INGRID HELGA RON DON RAY JOE JACK GARY LARRY KEVIN BRIAN ERIC DAN ED AL ART SAM MAX LEO
GEORGE FRED FRANK WALT KARL OTTO ERNST RALF BERND DIETER HEINZ JURGEN WOLF GERD MANFRED RICK CHUCK HANK WES VIC ROY STAN
CHRIS TONY ANDY PHIL NEIL COLIN GRAHAM KEITH ALAN IAN DOUG SCOTT CRAIG MATTI JARI PEKKA TIMO ARVO ZOLTAN LASZLO GABOR
MILAN PETR JIRI TOMAS MAREK PIOTR ADAM JACEK NIKO STAVROS YANNIS MEHMET AHMED RAJ SANJAY LEE CHEN WANG KIM TIM TED PAT
MARCO ENZO RENE GUY YVES DIRK WIM KEES HENK BERT ROB BART TOR KNUT NILS ARNE BO KURT HUGH OWEN REX CLIFF GLEN""".split()
PLACES = """LONDON LEEDS YORK BRISTOL GLASGOW DUBLIN CORK PARIS LYON NICE LILLE BERLIN MUNICH HAMBURG KOELN BONN DRESDEN ULM VIENNA
GRAZ LINZ ZURICH BERN BASEL ROME MILANO TORINO NAPOLI BARI MADRID SEVILLA VIGO LISBOA PORTO OSLO BERGEN STOCKHOLM MALMO
HELSINKI TURKU OULU RIGA TALLINN VILNIUS WARSAW KRAKOW PRAGUE BRNO BUDAPEST SOFIA VARNA ATHENS PATRAS MOSCOW KIEV MINSK
BOSTON CHICAGO DALLAS AUSTIN HOUSTON DENVER SEATTLE PORTLAND OHIO TEXAS MAINE FLORIDA TAMPA MIAMI ATLANTA NASHVILLE IOWA
KANSAS UTAH OREGON TORONTO OTTAWA CALGARY HALIFAX TOKYO OSAKA KYOTO NAGOYA SYDNEY PERTH BRISBANE AUCKLAND LIMA QUITO
SANTIAGO BOGOTA BAHIA RECIFE GENT ANTWERP LIEGE UTRECHT EDE BREDA AARHUS ODENSE CARDIFF BELFAST TUCSON PHOENIX RENO BOISE
OMAHA FARGO TULSA MEMPHIS DETROIT DAYTON TOLEDO ALBANY BUFFALO ERIE KENT DEVON WALES""".split()
STATES = """AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI
SC SD TN TX UT VT VA WA WV WI WY ON QC BC AB""".split()
RIGS = """K3 K2 KX2 KX3 K4 IC7300 IC705 IC7610 IC718 IC7100 FT817 FT818 FT857 FT891 FT991 FTDX10 FT101 TS590 TS480 TS520 TS850 TS440
QCX QMX ELECRAFT ICOM YAESU KENWOOD HOMEBREW HB FLEX QRP LABS TEN TEC ORION HW101 HW8 ARGONAUT KN8 G90""".split()
ANTENNAS = """DIPOLE|VERTICAL|YAGI|3 EL YAGI|BEAM|LOOP|LONG WIRE|LW|EFHW|END FED|G5RV|GP|INV V|INV VEE|WINDOM|DOUBLET|HEXBEAM|QUAD|
WIRE|MAG LOOP|OCF DIPOLE|DELTA LOOP|2 EL QUAD|TRIBANDER""".replace("\n", "").split("|")
WEATHER = "SUNNY CLOUDY RAIN RAINY COLD WARM HOT WINDY SNOW FOG CLEAR WET DRY NICE OVERCAST".split()
KEYS = "BUG|PADDLE|STRAIGHT KEY|OLD KEY|COOTIE|KEYER|KEYBOARD|VIBROPLEX|HAND KEY".split("|")
WORDS = """THE AND FOR WITH FROM THIS THAT HAVE HAS HAD WAS WERE WILL WOULD CAN COULD SHOULD MUST MAY MIGHT DO DOES DID DOING DONE
NOT BUT ALSO ONLY JUST STILL VERY MUCH MANY MORE MOST SOME ANY ALL BOTH EACH EVERY OTHER ANOTHER SAME OLD NEW GOOD BAD NICE GREAT
FINE BEST BETTER WELL REAL TRUE LONG SHORT HIGH LOW BIG SMALL LITTLE FAST SLOW EARLY LATE FIRST LAST NEXT NOW THEN HERE THERE
WHERE WHEN WHAT WHO HOW WHY IF SO AS AT BY IN ON OF OFF OUT UP DOWN OVER UNDER AFTER BEFORE ABOUT AROUND AGAIN TODAY TONIGHT
YESTERDAY TOMORROW MORNING EVENING NIGHT DAY WEEK MONTH YEAR TIME HOUR MINUTE SUMMER WINTER SPRING AUTUMN I ME MY WE US OUR YOU
YOUR HE SHE HIS HER THEY THEIR IT ITS AM IS ARE BE BEEN BEING GO GOES GOING WENT GONE COME CAME GET GOT GIVE GAVE TAKE TOOK MAKE
MADE SEE SAW SEEN HEAR HEARD LISTEN CALL CALLING CALLED WORK WORKED WORKING JOB RUN RUNNING RAN USE USED USING BUILD BUILT BUY
BOUGHT SELL SOLD FIND FOUND KEEP KEPT LET LEFT LEAVE LIVE LIVING LOVE LIKE ENJOY WANT NEED TRY TRIED TRYING THINK THOUGHT KNOW
KNEW SAY SAID TELL TOLD ASK HELP PLAY READ WRITE SEND SENDING SENT RECEIVE COPY COPIED START STARTED STOP FINISH WAIT WISH HOPE
THANK THANKS SORRY PLEASE CONGRATS CONGRATULATIONS WELCOME HAPPY GLAD SAD TIRED BUSY READY SURE MAYBE PERHAPS ALWAYS NEVER OFTEN
SOMETIMES USUALLY ALMOST NEARLY QUITE RATHER TOO ENOUGH HOUSE HOME GARDEN ROOM SHACK ROOF TREE TREES HILL MOUNTAIN VALLEY RIVER
LAKE SEA BEACH ISLAND FOREST FIELD FARM TOWN CITY VILLAGE ROAD STREET CAR TRUCK BIKE TRAIN BOAT SHIP PLANE BUS MILES KM FAMILY
FATHER MOTHER BROTHER SISTER SON DAUGHTER WIFE HUSBAND FRIEND FRIENDS KIDS CHILDREN BABY MAN MEN DOG CAT DOGS CATS HORSE BIRD
BIRDS FISH FOOD DINNER LUNCH BREAKFAST COFFEE TEA BEER WINE BREAD CAKE WATER ICE SUN MOON STARS SKY CLOUD STORM WIND SPEED POWER
ENGINE BATTERY SOLAR PANEL CABLE COAX TUNER TUBE TUBES AMP AMPLIFIER FILTER SPEAKER PHONES HEADPHONES MICROPHONE RADIO RADIOS SET
STATION SIGNAL SIGNALS NOISE BAND BANDS FREQUENCY METERS MAST TOWER GROUND RADIALS INSULATOR KIT CIRCUIT BOARD PROJECT TEST
CONTEST CLUB MEETING GROUP NET LICENSE EXAM CLASS SCHOOL TEACHER DOCTOR HOSPITAL HEALTH ARMY NAVY AIR FORCE COMPANY OFFICE SHOP
STORE MONEY PRICE CHEAP BOOK BOOKS MUSIC GUITAR PIANO MOVIE GAME CHESS GOLF TENNIS FOOTBALL HOCKEY SKIING SAILING HIKING CAMPING
CYCLING HUNTING PAINTING COOKING TRAVEL TRIP HOLIDAY VACATION BIRTHDAY CHRISTMAS EASTER PARTY PROBLEM TROUBLE BROKEN FIXED REPAIR
REPLACE LOST OPEN CLOSED WARM COLD HOT COOL DRY WET RED BLUE GREEN BLACK WHITE YELLOW BROWN HEAVY LIGHT STRONG WEAK CLEAR LOUD
QUIET EASY HARD SIMPLE FUNNY STRANGE BEAUTIFUL WOW OH YES NO NONE NOTHING SOMETHING EVERYTHING ANYTHING ONE TWO THREE FOUR FIVE
SIX SEVEN EIGHT NINE TEN HUNDRED HALF COUPLE FEW DOZEN STORY NEWS WORD WORDS NAMES PLACE PART SIDE END FED WIRE WAY THING THINGS
RETIRED BORN GREW MOVED STAYED VISIT VISITED BACK AWAY FAR NEAR CLOSE SOUTH NORTH EAST WEST CENTRAL FIST PADDLES PRACTICE LEARN
LEARNED LEARNING CODE SKILL BEGINNER""".split()
PREFIXES = """W K N AA AB AC AD AE AF AI AJ AK WA WB WD KA KB KC KD KE KF KG KI KJ KK N W K W K G M GM GW MM MW GI G M DL DK DJ DF DO
DL DK F F I IK IZ IW IU EA EB EC CT OH OG SM SA SE LA LB OZ OU PA PD PE PB ON OO OE HB9 HB OK OL OM SP SQ SO SN HA HG YO YU YT
9A S5 LZ SV SW UA RA R RW RZ UR US UT UX EW LY YL ES JA JH JR JE JF VK ZL VE VA PY PP LU CE CX HK ZS TA 4X 4Z EI TF XE CO KP4 KH6
VU BY BG BD HL DS YB HS 9V A6 A7 OD 5B LX 3A T7 IT9 IS0 EA8 CT3 TK 7X CN 5R FR FM TI HP""".split()
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

r = random


def pick(*options):
    return r.choice(options)


def chance(p):
    return r.random() < p


def callsign():
    prefix = r.choice(PREFIXES)
    digit = "" if prefix[-1].isdigit() and len(prefix) > 2 else str(r.randrange(10))
    call = prefix + digit + "".join(r.choices(LETTERS, k=r.choices([1, 2, 3], [1, 4, 6])[0]))
    if chance(0.07):
        call += pick("/P", "/P", "/M", "/QRP", "/MM", "/A", f"/{r.randrange(10)}")
    elif chance(0.02):
        call = r.choice(PREFIXES[60:]) + "/" + call
    return call


def invented():
    return "".join(r.choice("BCDFGHKLMNPRSTVW") + r.choice("AEIOU") + r.choice(["", "", *"NRSLTK"]) for _ in range(pick(1, 2, 2, 3)))


class Station:
    def __init__(self):
        self.call = callsign()
        self.name = r.choice(NAMES) if chance(0.8) else invented()[:7]
        place = r.choice(PLACES) if chance(0.75) else invented()
        if chance(0.25):
            place = pick("NR ", "NEAR ", "") + place + pick("", " " + r.choice(STATES))
        self.place = r.choice(STATES) if chance(0.08) else place
        self.rst = report()


def report():
    if chance(0.35):
        return pick("5NN", "599", "5NN", "599")
    digits = f"{r.choices([5, 4, 3], [8, 2, 1])[0]}{r.choices(range(2, 10), [1, 1, 2, 4, 3, 5, 3, 6])[0]}9"
    return digits.replace("9", "N") if chance(0.15) else digits


# A transmission is a list of (text, label).
def say(text):
    return [(text, 0)]


def end_mark(named=True):
    """How a turn is handed over."""
    return say(r.choices(["K", "<KN>", "<AR> K", "<AR> <KN>", "BK", "<BK>", "<AR>", "KN", "PSE K", ""], [8, 7, 4, 4, 2, 2, 2, 1, 1, 1])[0])


def sep():
    return say(r.choices(["<BT>", "", "=", ".", "ES", ",", "<BT> <BT>", "- "[:0]], [10, 5, 1, 1, 2, 1, 1, 1])[0])


def handover(me, other, repeat=0.2):
    """Both callsigns, as at the start and end of a turn."""
    out = []
    if chance(0.92):
        out += [(other.call, TO)]
        if chance(repeat):
            out += [(other.call, TO)]
        out += say("DE")
    elif chance(0.7):
        out += say("DE")
    out += [(me.call, FROM)]
    if chance(repeat):
        out += [(me.call, FROM)]
    return out


def rst(value):
    say_report = r.choices(["UR RST", "RST", "UR", "UR RST IS", "RST IS", "UR SIG", "U ARE", "SIGS", ""], [6, 4, 4, 3, 2, 1, 1, 1, 1])[0]
    out = say(say_report) + [(value, REPORT)]
    for _ in range(r.choices([0, 1, 2], [4, 5, 1])[0]):
        out += [(value, REPORT)]
    if chance(0.15):
        out += say(pick("FB SIG", "WID QSB", "QSB", "SOLID", "NICE SIG", "QRM", "IN QRN", "GUD SIG"))
    return out


def name(value):
    out = say(pick("NAME", "NAME IS", "OP", "NAME HR", "MY NAME IS", "OP IS", "HR NAME", "NAME HR IS", "HANDLE", "NM"))
    out += [(value, NAME)] * r.choices([1, 2, 3], [5, 6, 1])[0]
    return out


def place(value):
    out = say(pick("QTH", "QTH IS", "QTH HR", "MY QTH IS", "QTH NR", "HR QTH", "LOC", "IN", "QTH QTH"))
    out += [(value, PLACE)] * r.choices([1, 2], [6, 4])[0]
    return out


def setting(value):
    """A place told in a sentence, or by how far it is from one that is known."""
    side = pick("N", "S", "E", "W", "NE", "NW", "SE", "SW", "NORTH", "SOUTH", "EAST", "WEST")
    known = r.choice(PLACES)
    twice = [(value, PLACE)] * pick(1, 1, 2)
    return pick(
        say(pick("QTH", "QTH IS", "MY QTH IS", "QTH HR IS")) + [(f"{r.randrange(2, 90)} {pick('KM', 'KMS', 'MI', 'MILES')} {side} OF {value}", PLACE)],
        say(pick("QTH", "QTH IS", "IM", "I AM", "LIVE")) + say(pick("NR", "NEAR", "JUST OUTSIDE", "CLOSE TO")) + twice,
        say(f"{pick('IM', 'I AM', 'WE ARE', 'I LIVE')} IN A {pick('SMALL', 'LITTLE', 'NICE', 'QUIET')} {pick('PLACE', 'TOWN', 'VILLAGE')} CALLED") + twice
        + (say(f"{pick('ON THE', 'IN THE')} {side} {pick('COAST', 'PART', 'END')} OF") + [(known, PLACE)] if chance(0.5) else []),
        say("QTH") + [(f"{value} {pick('IN', 'IN THE')} {side} {known}", PLACE)],
        say(pick("QTH IS A FARM IN", "WE MOVED TO", "I LIVE IN", "NOW IN", "QTH IS")) + twice,
    )


def aside(other):
    """Talk that names the other station in passing, or speaks of a place without giving one."""
    call = [(other.name, NAME)]
    return pick(
        say(pick("OK", "YES", "VG", "NO", "FB", "R", "WELL", "THATS RIGHT", "NICE ONE", "HI", "SO", "SRI")) + call + say(sentence()),
        say(sentence()) + call,
        say(pick("THATS MY QTH U DRIVE PAST", "YES THATS MY QTH", "I KNOW UR QTH WELL", "IS UR QTH NEAR THE SEA ?", "UR QTH SOUNDS NICE",
                 "NICE QTH", "NEVER BEEN TO UR QTH", "IS UR PLACE ON THE SIDE OF THE HWY ?", "I DRIVE PAST QUITE OFTEN", "WE WERE THERE LAST YEAR",
                 "HOPE TO MOVE QTH SOON", "THE QTH IS QUIET", "QTH IS NOISY TODAY")),
        say(pick("NICE TO CATCH UP AGN", "NICE TO TOUCH BASE", "GUD TO HR U AGN", "LONG TIME NO HR", "WE WKD BACK IN MARCH")) + call,
    )


SAID = [
    "IM RUNNING {n} W FRM {a} {thing} BUT IT {does}", "THE {who} IS OUT AT THE MOMENT SO I HAVE A LITTLE TIME", "THERE IS A {thing} SALE ON {day}",
    "R U GOING ?", "RU GOING ?", "I HPE TO GET TO THE {thing}", "PROPGN NOT VY GUD FER {band} ATM", "SO I WENT TO {band} ES CHATTED WID THE YANKS",
    "IM TAKING A BRK ES WILL GET A COFFEE", "WILL LET U GO FER {food}", "ITS A NICE {n} C HR WID A {adj} BREEZE", "THE WX WAS {adj} YDAY",
    "WXHR IS VY {adj} ES ITS SLIGHTLY {adj}ER", "I THINK {n} C", "NOTE UR PWR", "THE {thing} IS {adj} TODAY", "MY {who} SAYS HI", "I NEED A NEW {thing}",
    "JUST FIXED THE {thing}", "WILL TRY {band} LATER", "BAND WAS {adj} LAST NITE", "USING THE {thing} I GOT FRM MY {who}", "UR {thing} SOUNDS {adj}",
    "ANT IS ONLY {n} FT UP IN THE TREE", "GOT RAIN ES WIND HR", "WE HAVE SNOW HR", "NO SNOW YET", "THE {who} WANTS TO GO TO THE {thing}",
    "DO U STILL USE THE {thing} ?", "HAD {food} WID MY {who}", "MUST FEED THE DOG", "HAPPY NEW YEAR TO U ES UR FAMILY", "MERRY XMAS",
    "I WISH U ES UR FAMILY ALL THE BEST", "WILL BE GLAD TO MEET U AGN", "HPE TO WRK U AGN ON {band}", "BEEN QRL WID WRK", "UR SIG IS UP ES DWN",
    "SUM QSB BUT SOLID CPY", "I MISSED THE LAST BIT", "TELL ME ABT UR {thing}", "THAT IS A {adj} {thing}", "ITS {adj} HR", "IT TENDS TO MELT THE {thing}",
]  # fmt: skip
FILL = dict(
    who="XYL WIFE SON DAUGHTER FRIEND NEIGHBOR BROTHER DAD BOSS HUSBAND".split(),
    thing="CAR BOOT|HAM FEST|CABLE|TUNER|ANTENNA|AMP|KEYER|PADDLE|TOWER|BEAM|LOOP|BATTERY|SHED|BOAT|GARDEN|HOUSE|BUG|MIC|RADIO|LAPTOP|ROOF|COAX".split("|"),
    does=["TENDS TO MELT THE CABLE", "WORKS FB", "GETS HOT", "IS OLD", "IS NOISY", "TRIPS THE BREAKER", "IS GUD ENUF"],
    adj="NICE COLD WARM WET DRY LOUSY PLSNT WINDY GREAT BAD QUIET NOISY OLD NEW LOUD WEAK".split(),
    band="20M 15M 40M 80M 10M 30M 17M 12M 160M".split(),
    day=["JAN 17", "SUNDAY", "SATURDAY", "THE 5TH", "MAY 2", "FRIDAY", "SEPT 30"],
    food="COFFEE DINNER LUNCH TEA BREAKFAST SUPPER BEER".split(),
    a=["A", "AN OLD", "MY", "THE"],
)
# Pleasantries in other languages, as they are sent in Latin letters. None of it is a name.
FOREIGN = """HERZLICHEN DANK FUER DEN ANRUF|DANKE FUER QSO|GUTEN TAG LIEBER|VIELE GRUESSE|ALLES GUTE UND GESUNDHEIT|GUTES NEUES JAHR|AWDH|MEIN QTH IST
HOLA BUENOS DIAS|MUCHAS GRACIAS POR EL QSO|UN ABRAZO|FELIZ ANO NUEVO|SALUDOS AMIGO|BUENAS TARDES|CIAO CARO|GRAZIE PER IL QSO|BUONA GIORNATA|TANTI AUGURI|BUON ANNO
BONJOUR CHER AMI|MERCI POUR LE QSO|BONNE JOURNEE|BONNE ANNEE|AMITIES|ZDRAVEJ RADVAM SE DA TE CHUA|ZDR RADWAM SE|MNOGO BLAGODARQ|BLAGODARA ZA VRASKATA
JELAA TI VSICKO NAJ HUBAVO ZA NOVATA GODINA|CHESTITA NOVA GODINA NA TEB I SEMEJSTVOTO|SXQO TI POVELAVAM|BXDETE ZDRAWI|SPASIBO ZA SVQZX|S NOWYM GODOM|ZDOROWXQ I UDACHI|DOBRYJ DENX
GOD JUL OG GODT NYTT AR|TACK FOR QSO|HYVAA UUTTA VUOTTA|KIITOS QSO|DZIEKUJE ZA QSO|WSZYSTKIEGO NAJLEPSZEGO|DOBRY DEN|HODNE STESTI|KOSZONOM A QSOT|BUEK""".replace("\n", "|").split("|")  # fmt: skip


def sentence():
    text = r.choice(SAID)
    for key, options in FILL.items():
        while "{" + key + "}" in text:
            text = text.replace("{" + key + "}", r.choice(options), 1)
    return text.replace("{n}", str(r.randrange(2, 500)))


def greeting(other):
    out = say(pick("GM", "GA", "GE", "GD", "HI", "HELLO", "R GM", "R R GE", "R", "GUD DAY", "GE ES", "FB"))
    if chance(0.5):
        out += say(pick("DR OM", "OM", "DR", "OLD MAN", "ALL"))
    elif chance(0.4):
        out += [(other.name, NAME)]
    return out


def thanks(other):
    out = say(pick("TNX FER CALL", "TNX CALL", "TU FER CALL", "TKS FER CALL", "TNX FER RPRT", "TNX RPT", "TU FER REPORT",
                   "MNI TNX FER NICE RPRT", "THANKS FOR THE CALL", "TNX FER INFO", "TNX FER QSO", "FB ON ALL", "SOLID CPY",
                   "FB CPY", "QSL ALL", "R R FB", "ALL OK", "RR TNX", "UR SIG GUD HR", "NICE TO MEET U"))
    if chance(0.35):
        out += say(pick("DR", "", "OM")) + [(other.name, NAME)]
    return out


def chat(me, other):
    """A sentence about anything."""
    watts = pick("5", "10", "50", "100", "100", "200", "400", "500", "1", "2", "3", "599"[:0] + "25", "1 KW", "80")
    temp = str(r.randrange(-15, 38)).replace("-", "MINUS ")
    options = [
        lambda: f"RIG {pick('', 'IS ', 'HR ', 'HR IS ')}{r.choice(RIGS)} {pick('PWR', 'ES', 'RUNNING', '')} {watts}{pick('W', ' W', ' WATTS', 'WATTS')}",
        lambda: f"ANT {pick('', 'IS ', 'HR ')}{pick('', 'A ')}{r.choice(ANTENNAS)}{pick('', '', f' UP {r.randrange(5, 25)}M', f' AT {r.randrange(15, 70)} FT')}",
        lambda: f"WX {pick('', 'IS ', 'HR ', 'HR IS ')}{r.choice(WEATHER)} {pick('', 'ES')} {pick('', 'TEMP ')}{temp}{pick('C', ' C', 'F', ' F', ' DEG')}",
        lambda: f"PWR {pick('', 'IS ', 'HR ')}{watts}{pick('W', ' W', ' WATTS')}",
        lambda: f"AGE {pick('', 'IS ', 'HR ')}{r.randrange(15, 92)}{pick('', ' YRS', ' YEARS')}",
        lambda: f"{pick('BEEN', 'HAM', 'LIC', 'LICENSED')} {pick('HAM FER ', 'SINCE ', 'FER ')}{pick(str(r.randrange(2, 65)) + ' YRS', str(r.randrange(1955, 2026)))}",
        lambda: f"KEY {pick('IS', 'HR', 'HR IS')} {r.choice(KEYS)}",
        lambda: f"{pick('I AM', 'AM', 'I')} RETIRED {pick('', 'ENGINEER', 'TEACHER', 'NURSE', 'FARMER', 'PILOT', 'NOW')}",
        lambda: pick("HW CPY", "HW CPY?", "HW?", "HW", "HOW COPY?", "SO HW CPY?", "HW CPY OM?", "OK?"),
        lambda: pick("COND NOT SO GUD TODAY", "CONDX FB TODAY", "BAND IS NOISY", "LOTS OF QRM HR", "QRN HR", "SRI QRM", "SRI QSB",
                     "BAND OPEN TO EU", "BAND IS QUIET", "FB SIG INTO HR", "UR KEYING IS FB", "NICE FIST OM", "NICE KEYING"),
        lambda: pick("PSE QSL VIA BURO", "QSL VIA LOTW", "QSL OK BURO", "QSL VIA EQSL", "WILL QSL", "PSE UR QSL", "QSL SURE", "QSL VIA QRZ.COM"),
        lambda: pick("OP TO WORK LATER", "XYL CALLS FOR DINNER", "MUST GO QRT", "TIME FER LUNCH", "HAVE 2 DOGS", "JUST BACK FROM WORK",
                     "WORKING ON THE CAR", "NEW HAM HR", "FIRST CW QSO", "LEARNING CW", "PSE QRS", "GOING TO WALK THE DOG",
                     "GRANDKIDS ARE HR", "I LIKE FISHING", "ALSO LIKE MUSIC ES BOOKS", "BUILT THE RIG FROM A KIT", "USING NEW KEY HI HI"),
        lambda: pick("PSE UR NAME AGN?", "NAME AGN?", "QTH AGN?", "PSE AGN UR RST", "WHAT IS UR RIG?", "UR ANT?", "WHAT RIG U USE?",
                     "HOW IS UR WX?", "WHERE ARE U?", "UR QTH?", "U NEAR THE SEA?"),
        lambda: f"{pick('SOTA', 'REF')} {pick('G', 'W', 'DM', 'F')}/{''.join(r.choices(LETTERS, k=2))}-{r.randrange(1, 400):03d}".replace("-", pick("", " ", "-")).replace("-", " "),
        lambda: f"PARK {pick('US', 'K', 'DE', 'GB')}{pick('', ' ')}{r.randrange(100, 9999)}",
        lambda: f"{pick('LOC', 'GRID')} {pick('IO', 'JO', 'JN', 'EM', 'FN', 'CN', 'DM')}{r.randrange(100):02d}{pick('', 'XM', 'AB', 'QQ')}",
    ]
    return say(r.choice(options)())


def words():
    """Ordinary words in any order, so that a word not seen before is not taken for a name."""
    if chance(0.55):
        return say(" ".join(sentence() + pick("", "", " .", ".", " =", ",") for _ in range(pick(1, 1, 2, 3))))
    if chance(0.12):
        return say(" ".join(r.choice(FOREIGN) for _ in range(pick(1, 2, 3))))
    out = []
    for _ in range(pick(1, 2, 4, 6, 9, 14)):
        w = r.random()
        out.append(r.choice(WORDS) if w < 0.86 else str(r.randrange(1, 2030)) if w < 0.92 else invented() + pick("ING", "ED", "S", "LY", "ER"))
    return say(" ".join(out))


def goodbye(me, other):
    out = say(pick("TNX FER QSO", "TNX FB QSO", "TNX FER NICE QSO", "TU FER FB QSO", "TKS QSO", "MNI TNX QSO", "THANKS", "FB", "OK"))
    if chance(0.5):
        out += [(other.name, NAME)]
    for part in ["HPE CUAGN", "CUL", "BEST DX", "GL", "GL ES DX", "HAVE A NICE DAY", "GB", "GN", "GOD BLESS", "CU"]:
        if chance(0.13):
            out += say(part)
    out += say(pick("73", "73", "73 73", "VY 73", "73 ES GL", "BEST 73", "73 ES GUD DX", "VY 73 ES HPE CUAGN", "72", "88"))
    return out


def cq(me):
    kind = r.choices(["", "TEST", "DX", "POTA", "SOTA", "QRP", "SKCC", "CWT", "FD", "EU"], [12, 2, 2, 2, 2, 1, 1, 1, 1, 1])[0]
    out = []
    for _ in range(r.choices([1, 2, 3], [5, 4, 1])[0]):
        out += say(" ".join(["CQ"] * r.choices([1, 2, 3, 4], [2, 4, 4, 1])[0] + ([kind] if kind else [])))
        out += say(pick("DE", "DE", "DE", "", "DE DE")) + [(me.call, FROM)] * r.choices([1, 2, 3], [4, 6, 2])[0]
        if kind and chance(0.4):
            out += say(kind)
    return out + say(r.choices(["K", "<AR> K", "<AR>", "PSE K", "", "<KN>", "<AR> PSE K"], [8, 3, 2, 2, 3, 1, 1])[0])


def answer(me, other):
    """A first call to someone."""
    how = r.random()
    if how < 0.3:
        return [(me.call, FROM)] * pick(1, 1, 2) + say(pick("", "", "K"))
    out = [(other.call, TO)] * pick(1, 1, 2) + say("DE") if how < 0.8 else say("DE")
    return out + [(me.call, FROM)] * pick(1, 2, 2, 3) + end_mark()


def query(me, other):
    call = other.call
    part = call[: pick(2, 3)] if chance(0.5) else call[-pick(2, 3) :]
    return pick(
        [(part, TO)] + say("?"),
        say("QRZ?") + say("DE") + [(me.call, FROM)] + say("K"),
        say("AGN?"),
        say("AGN PSE K"),
        say("?"),
        [(part, TO)] + say("AGN?"),
        say("QRZ?"),
        say("UR CALL AGN? K"),
    )


def ragchew(a, b):
    """The usual contact: reports, names and places, then talk about anything, then goodbyes."""
    turns = [(a, cq(a)) for _ in range(pick(0, 1, 1, 1, 2))]
    if chance(0.9):
        turns += [(b, answer(b, a))]
        if chance(0.12):
            turns += [(a, query(a, b)), (b, answer(b, a))]
    who, other, told = a, b, {a: 0, b: 0}
    formal = pick(0.95, 0.85, 0.5, 0.2)
    for i in range(pick(2, 4, 4, 5, 6, 8)):
        out = []
        if chance(formal):
            out += handover(who, other)
        elif chance(0.6):
            out += say(pick("R", "R R", "BK", "<BK>", "OK", "RR", "FB", "QSL", "R FB", "TU"))
        if chance(0.6):
            out += greeting(other)
        if chance(0.7):
            out += thanks(other)
        if chance(0.12):
            out += words()
        if told[who] == 0:
            parts = [rst(who.rst)]
            if chance(0.75):
                parts.append(name(who.name))
            if chance(0.75):
                parts.append(place(who.place) if chance(0.75) else setting(who.place))
            if chance(0.3):
                r.shuffle(parts)
        else:
            parts = [words() if chance(0.45) else aside(other) if chance(0.2) else chat(who, other) for _ in range(pick(0, 1, 2, 2, 3, 4))]
            if told[who] == 1 and chance(0.25):
                parts.append(name(who.name))
            if told[who] == 1 and chance(0.25):
                parts.append(place(who.place))
        told[who] += 1
        for part in parts:
            out += sep() + part
        if chance(0.4):
            out += sep() + say(pick("HW CPY?", "HW?", "HW", "HW CPY", "SO HW?", "OK?", "HW CPY OM?"))
        out += handover(who, other) if chance(formal) else []
        turns.append((who, out + end_mark()))
        who, other = other, who
    for i in range(pick(1, 2, 2, 3)):
        out = (handover(who, other) if chance(formal) else say(pick("R", "FB", "OK", "R R", ""))) + goodbye(who, other)
        if chance(formal):
            out += say(pick("<AR>", "", "<SK>")) + handover(who, other, 0.1)
        turns.append((who, out + say(pick("<SK>", "<SK> K", "<SK> <KN>", "SK", "<SK> E E", "TU E E", "<SK> <CL>", "", "K", "<SK> SK"))))
        who, other = other, who
    for _ in range(pick(0, 0, 1, 2, 2)):
        turns.append((who, say(pick("E E", "EE", "TU E E", "73 E E", "TU", "GB E E", "E", "73", "GL", "I I"))))
        who, other = other, who
    return turns


def exchange(a, others, kind):
    """One station working several quickly, as in a contest, from a hilltop or in a pile-up."""
    turns, serial = [], r.randrange(1, 900)
    if chance(0.8):
        turns.append((a, cq(a)))
    for b in others:
        number = str(serial).zfill(3).replace("0", pick("0", "T")).replace("9", pick("9", "N"))
        info = pick(number, r.choice(STATES), str(r.randrange(1, 41)), b.name, number)
        own = pick(number, r.choice(STATES), str(r.randrange(1, 41)), a.name)
        serial += r.randrange(1, 40)
        for _ in range(pick(1, 1, 1, 2)):
            turns.append((b, [(b.call, FROM)] * pick(1, 1, 1, 2)))
        if chance(0.2):
            turns += [(a, query(a, b)), (b, [(b.call, FROM)] * pick(1, 2))]
        fast = pick("5NN", "5NN", "599", "55N", a.rst)
        first = [(b.call, TO)] + say(pick("", "", pick("GM", "GA", "GE"), "TU", "UR")) + [(fast, REPORT)] * pick(1, 1, 2)
        if kind == "contest" and own:
            first += [(own, NAME if own == a.name else 0)]
        turns.append((a, first + say(pick("", "", "BK", "<BK>", "K", "TU"))))
        back = say(pick("", "TU", "R", "BK", "R R", "<BK>", "BK TU", "R TU", "QSL")) + say(pick("", "UR", pick("GM", "GA", "GE")))
        back += [(pick("5NN", "5NN", "599", b.rst), REPORT)] * pick(1, 1, 2)
        if kind == "contest" or chance(0.5):
            back += [(info, NAME if info == b.name else 0)] * pick(1, 1, 2)
        turns.append((b, back + say(pick("", "", "TU", "73", "BK", "<BK>", "TU 73", "K"))))
        close = say(pick("TU", "TU", "R TU", "TU 73", "QSL TU", "BK TU 73", "73 TU", "CFM TU", "TU 73 GL"))
        close += pick(say(""), [(a.call, FROM)], say("DE") + [(a.call, FROM)], say("QRZ?") + [(a.call, FROM)], say("QRZ?"), say("E E"), cq(a))
        turns.append((a, close))
        if chance(0.15):
            turns.append((b, say(pick("73", "TU", "E E", "TU 73 E E", "EE"))))
    return turns


def net(stations):
    """Several stations taking turns."""
    turns, control = [], stations[0]
    turns.append((control, say("QNI NET" if chance(0.3) else "QST QST") + say("DE") + [(control.call, FROM)] + end_mark()))
    for s in stations[1:]:
        turns.append((s, say("DE") + [(s.call, FROM)] * pick(1, 2) + end_mark()))
        turns.append((control, [(s.call, TO)] + greeting(s) + rst(control.rst) + end_mark()))
        turns.append((s, handover(s, control) + rst(s.rst) + (name(s.name) if chance(0.5) else []) + chat(s, control) + end_mark()))
        turns.append((control, say(pick("R", "TU", "R TU", "FB")) + [(s.name, NAME)] + say(pick("73", "NEXT", "QRX", "<AS>", "TU")) + end_mark()))
    return turns


def contact():
    """A contact as (station, [(text, label)]) turns."""
    kind = r.choices(["ragchew", "contest", "portable", "net", "three"], [10, 3, 4, 1, 1])[0]
    stations = [Station() for _ in range(6)]
    if kind == "ragchew":
        turns = ragchew(*stations[:2])
    elif kind == "three":
        turns = ragchew(*stations[:2])
        at = r.randrange(1, len(turns))
        turns = turns[:at] + [(stations[2], answer(stations[2], stations[0]))] + turns[at:] + ragchew(stations[0], stations[2])[-4:]
    elif kind == "net":
        turns = net(stations[: pick(3, 4, 5)])
    else:
        turns = exchange(stations[0], stations[1 : pick(2, 3, 4, 6)], kind)
    clean = []
    for who, parts in turns:
        parts = [(" ".join(text.split()), label) for text, label in parts if text.strip()]
        if parts:
            clean.append((who, parts))
    return clean


if __name__ == "__main__":
    for _ in range(4):
        for who, parts in contact():
            print(f"{who.call:>10}: " + " ".join(t for t, _ in parts))
        print()
