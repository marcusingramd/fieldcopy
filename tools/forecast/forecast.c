// A small way into ITU-R P.533 for the browser and the apps: one path, hour and frequency at a time.
// The ITU's source is included as one file, as its headers define variables. See build.sh and build.rs.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef __EMSCRIPTEN__
// Only the browser's version has files, and a library must not take the place of these for the rest of the app.
#define dlopen forecast_open
#define dlsym forecast_symbol
#define fopen forecast_file
#define fgets forecast_line
#define fclose forecast_close
#define RTLD_NOW 2
void *forecast_open(const char *name, int flags);
void *forecast_symbol(void *library, const char *name);
FILE *forecast_file(const char *name, const char *mode);
char *forecast_line(char *line, int size, FILE *file);
int forecast_close(FILE *file);
#endif

#include "Noise.h"
#include "InitializeNoise.c"
#include "Noise.c"
#include "NoiseMemory.c"
#include "P533.h"
#include "Between7000kmand9000km.c"
#include "CalculateCPParameters.c"
#include "CircuitReliability.c"
#include "ELayerScreeningFrequency.c"
#include "Geometry.c"
#include "InitializePath.c"
#include "MUFBasic.c"
#include "MUFOperational.c"
#include "MUFVariability.c"
#include "Magfit.c"
#include "MedianAvailableReceiverPower.c"
#include "MedianSkywaveFieldStrengthLong.c"
#include "MedianSkywaveFieldStrengthShort.c"
#include "P533.c"
#include "PathMemory.c"
#include "ReadP1239.c"
#include "ReadType13.c"
#include "ValidatePath.c"

// The ITU's source looks for its noise library when it runs. It is part of this file instead.
void *dlopen(const char *name, int flags) {
  return &dllNoise;
}

void *dlsym(void *library, const char *name) {
  if (!strcmp(name, "Noise")) return Noise;
  if (!strcmp(name, "AllocateNoiseMemory")) return AllocateNoiseMemory;
  if (!strcmp(name, "FreeNoiseMemory")) return FreeNoiseMemory;
  if (!strcmp(name, "InitializeNoise")) return InitializeNoise;
  if (!strcmp(name, "P372Version")) return P372Version;
  if (!strcmp(name, "P372CompileTime")) return P372CompileTime;
  return NULL;
}

#ifndef __EMSCRIPTEN__
struct text {
  const char *at, *end;
};
static struct text noise, deciles;

/** Sets what is read as the month's noise and as the decile factors. */
void forecast_texts(const char *a, size_t sizeA, const char *b, size_t sizeB) {
  noise = (struct text){a, a + sizeA};
  deciles = (struct text){b, b + sizeB};
}

FILE *forecast_file(const char *name, const char *mode) {
  return (FILE *)(strstr(name, "COEFF") ? &noise : &deciles);
}

char *forecast_line(char *line, int size, FILE *file) {
  struct text *from = (struct text *)file;
  int i = 0;
  while (i < size - 1 && from->at < from->end) {
    line[i++] = *from->at;
    if (*from->at++ == '\n') break;
  }
  if (!i) return NULL;
  line[i] = 0;
  return line;
}

int forecast_close(FILE *file) {
  return 0;
}
#endif

#define HOURS 24
#define LONGITUDES 241
#define LATITUDES 121
#define LEVELS 2
#define VALUES (HOURS * LONGITUDES * LATITUDES * LEVELS)

static struct PathData path;
static float values[2 * VALUES];

/** Room for foF2 and then M(3000)F2, each by sunspot number, longitude, latitude and hour. */
float *ionosphere(void) {
  return values;
}

/** Reads the month's noise and the decile factors from /data/, after the ionosphere has been filled in. 0 if it worked. */
int load(int month) {
  if (!path.foF2 && AllocatePathMemory(&path) != RTN_ALLOCATEP533OK) return 1;
  float *from = values;
  float ****maps[] = {path.foF2, path.M3kF2};
  for (int map = 0; map < 2; map++)
    for (int level = 0; level < LEVELS; level++)
      for (int lng = 0; lng < LONGITUDES; lng++)
        for (int lat = 0; lat < LATITUDES; lat++)
          for (int hour = 0; hour < HOURS; hour++) maps[map][hour][lng][lat][level] = *from++;
  path.month = month - 1;
  if (ReadFamDud(&path.noiseP, "/data/", path.month) != RTN_READFAMDUDOK) return 2;
  if (ReadP1239(&path, "/data/") != RTN_READP1239OK) return 3;
  if (!path.A_tx.pattern) {
    IsotropicPattern(&path.A_tx, 0, TRUE);
    IsotropicPattern(&path.A_rx, 0, TRUE);
  }
  path.year = 2000;
  path.Modulation = ANALOG;
  path.SorL = SHORTPATH;
  path.SNRXXp = 90;
  path.noiseP.ManMadeNoise = RESIDENTIAL;
  return 0;
}

/** The sunspot number, power in dB over 1 kW with the antenna's gain, and the signal needed over the noise in 1 Hz. */
void station(int sunspots, double power, double needed) {
  path.SSN = sunspots;
  path.txpower = power;
  path.BW = 1;
  path.SNRr = needed;
}

/** The share of days, in percent, on which a signal gets through at an hour from 0 to 23 UTC. Below 0 if it failed. */
double chance(double lat, double lng, double toLat, double toLng, int hour, double mhz) {
  path.L_tx.lat = lat * D2R;
  path.L_tx.lng = lng * D2R;
  path.L_rx.lat = toLat * D2R;
  path.L_rx.lng = toLng * D2R;
  // Its hours go from 1 to 24.
  path.hour = (hour + 23) % 24;
  path.frequency = mhz;
  int result = P533(&path);
  return result == RTN_P533OK ? path.BCR : -result;
}
