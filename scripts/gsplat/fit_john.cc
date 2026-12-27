// Single-threaded analytic gradient of projected alpha compositing.
// Order, centers and ellipsoid axes are fixed by the source skin. Derivatives
// are taken w.r.t. continuous sRGB, opacity and one or three log scale offsets per point.
// The student uses the exact cutoff, support and pixel footprint of
// GaussianCloud.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
struct Pixel {
  float r, g, b, t;
};
struct Splat {
  float x, y;
#ifdef AXIS_FIT
  float u[3], v[3];  // Three projected principal axes, before pixel floor.
#else
  float A, B, C;  // Symmetric 2D covariance before pixel floor.
#endif
};
#ifdef AXIS_FIT
constexpr int stride = 7;
#else
constexpr int stride = 5;
#endif
static_assert(sizeof(Splat) == (stride == 7 ? 8 : 5) * sizeof(float));
extern "C" int attributes_per_splat() { return stride; }
extern "C" int raster(int side, int count, const int32_t* order,
                      const Splat* splats, const float* attr, const float* bg,
                      float* result, const float* target, float* grad) {
  const int n = side * side;
  std::vector<Pixel> p(n);
  int hits = 0;
  for (int pass = 0; pass < (target ? 2 : 1); pass++) {
    std::fill(p.begin(), p.end(), Pixel{0, 0, 0, 1});
    for (int k = 0; k < count; k++) {
      int i = order[k];
      const float* r = attr + i * stride;
      if (r[3] < .003f) continue;
      auto s = splats[i];
#ifdef AXIS_FIT
      float a = .3f, b = 0.f, c = .3f;
      for (int j = 0; j < 3; ++j) {
        float f = std::exp(r[4 + j]);
        s.u[j] *= f;
        s.v[j] *= f;
        a += s.u[j] * s.u[j];
        b += s.u[j] * s.v[j];
        c += s.v[j] * s.v[j];
      }
#else
      float f = std::exp(r[4] * 2), a = s.A * f + .3f, b = s.B * f,
            c = s.C * f + .3f;
#endif
      float inv = 1 / (a * c - b * b), ia = c * inv, ib = -b * inv,
            ic = a * inv;
      float rx = 3 * std::sqrt(a), ry = 3 * std::sqrt(c);
      int x0 = std::max(0, (int)std::floor(s.x - rx)),
          x1 = std::min(side, (int)std::ceil(s.x + rx));
      int y0 = std::max(0, (int)std::floor(s.y - ry)),
          y1 = std::min(side, (int)std::ceil(s.y + ry));
      if (x0 >= x1 || y0 >= y1) continue;
      float g[stride] = {};
      for (int y = y0; y < y1; y++) {
        float dy = y + .5f - s.y;
        // Intersection of this row with the 3-sigma ellipse.
        float cx = s.x - ib * dy / ia;
        float ext = std::sqrt(std::max(0.f, (9 - dy * dy / c) / ia));
        int start = std::max(x0, (int)std::floor(cx - ext)),
            stop = std::min(x1, (int)std::ceil(cx + ext));
        for (int x = start; x < stop; x++) {
          int idx = y * side + x;
          Pixel& v = p[idx];
          if (v.t < .00005f) continue;
          float dx = x + .5f - s.x;
          float ux = ia * dx + ib * dy, uy = ib * dx + ic * dy,
                d = dx * ux + dy * uy;
          if (d > 9.f) continue;
          float e = std::exp(-.5f * d), alpha = std::min(.99999f, r[3] * e);
          if (alpha < .003f) continue;
          float z = alpha * v.t;
          if (pass) {
            const float *C = result + idx * 3, *T = target + idx * 3;
            float gr = C[0] - T[0], gg = C[1] - T[1], gb = C[2] - T[2];
            g[0] += gr * z;
            g[1] += gg * z;
            g[2] += gb * z;
            float ga = (gr * (v.r + v.t * r[0] - C[0]) +
                        gg * (v.g + v.t * r[1] - C[1]) +
                        gb * (v.b + v.t * r[2] - C[2])) /
                       (1 - alpha);
            g[3] += ga * e;
#ifdef AXIS_FIT
            // d(alpha)/d(log scale_j) = alpha (axis_j dot inverseCovDelta)^2.
            for (int j = 0; j < 3; ++j) {
              float projection = ux * s.u[j] + uy * s.v[j];
              g[4 + j] += ga * alpha * projection * projection;
            }
#else
            g[4] += ga * alpha * (d - .3f * (ux * ux + uy * uy));
#endif
          }
          v.r += r[0] * z;
          v.g += r[1] * z;
          v.b += r[2] * z;
          v.t *= 1 - alpha;
          hits++;
        }
      }
      if (pass)
        for (int j = 0; j < stride; j++) grad[i * stride + j] = g[j];
    }
    if (!pass)
      for (int k = 0; k < n; k++) {
        auto v = p[k];
        result[k * 3] = v.r + bg[0] * v.t;
        result[k * 3 + 1] = v.g + bg[1] * v.t;
        result[k * 3 + 2] = v.b + bg[2] * v.t;
      }
  }
  return hits;
}
