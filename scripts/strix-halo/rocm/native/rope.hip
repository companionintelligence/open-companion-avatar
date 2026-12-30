// Fixed 12 heads of width 128. Each thread processes three pairs.
// One group per token keeps both the row norm and rotation on chip.
#include <hip/hip_runtime.h>
#include <hip/hip_bfloat16.h>
using B = hip_bfloat16;
constexpr int width = 1536;
constexpr int threads = 256;

__global__ void rotate(const B* x, const B* gain, const float* cosine, const float* sine,
                       B* result, int pitch, float epsilon) {
    const int lane = threadIdx.x;
    const int row = blockIdx.x;
    const int phase = row * 64 + lane % 64;
    __shared__ float sums[threads];
    float left[3], right[3];
    float power = 0;
    #pragma unroll
    for (int j = 0; j < 3; ++j) {
        int index = row * pitch + 2 * (lane + threads * j);
        left[j] = float(x[index]);
        right[j] = float(x[index + 1]);
        power += left[j] * left[j] + right[j] * right[j];
    }
    sums[lane] = power;
    __syncthreads();
    for (int n = threads / 2; n; n >>= 1) {
        if (lane < n) sums[lane] += sums[lane + n];
        __syncthreads();
    }
    float r = rsqrtf(sums[0] / width + epsilon);
    float c = cosine[phase], s = sine[phase];
    #pragma unroll
    for (int j = 0; j < 3; ++j) {
        int index = 2 * (lane + threads * j);
        float a = float(B(float(B(left[j] * r)) * float(gain[index])));
        float b = float(B(float(B(right[j] * r)) * float(gain[index + 1])));
        result[row * width + index] = B(a * c - b * s);
        result[row * width + index + 1] = B(a * s + b * c);
    }
}

hipError_t launch_rope(const void* x, const void* gain, const float* c, const float* s,
                       void* result, int length, int pitch, float epsilon, hipStream_t stream) {
    rotate<<<length, threads, 0, stream>>>(static_cast<const B*>(x), static_cast<const B*>(gain),
                                         c, s, static_cast<B*>(result), pitch, epsilon);
    return hipGetLastError();
}
