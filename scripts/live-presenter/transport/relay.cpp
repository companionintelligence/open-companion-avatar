// FlashHead wire adapter. One Annex B access unit in, one JPEG out. No frame queue.
// The browser never sees H.264 and keeps the existing audio and landmark clocks.
#include <array>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
#ifdef __APPLE__
#include <pthread/qos.h>
#endif
extern "C" {
#include <libavcodec/avcodec.h>
#include <libswscale/swscale.h>
#include <turbojpeg.h>
#include <json-c/json.h>
}

namespace {
using Clock = std::chrono::steady_clock;
constexpr int side = 448, max_bytes = 1 << 20;
using Json = std::unique_ptr<json_object, decltype(&json_object_put)>;
void require(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}
json_object* field(json_object* o, const char* key, enum json_type kind) {
    json_object* v = nullptr;
    require(json_object_object_get_ex(o, key, &v) && json_object_is_type(v, kind), "invalid header field");
    return v;
}
std::string text(json_object* o, const char* key) {
    auto v = field(o, key, json_type_string);
    return std::string(json_object_get_string(v), json_object_get_string_len(v));
}
int bounded(json_object* o, const char* key, int lo, int hi) {
    const auto n = json_object_get_int64(field(o, key, json_type_int));
    require(n >= lo && n <= hi, "packet value out of range");
    return int(n);
}
void check(int result, const char* operation) {
    require(result >= 0, operation);
}

class Decoder {
    AVCodecContext* ctx = nullptr;
    AVFrame* frame = av_frame_alloc();
    AVPacket* packet = av_packet_alloc();
    SwsContext* scaler = nullptr;
    tjhandle tj = tj3Init(TJINIT_COMPRESS);
    std::vector<uint8_t> rgb = std::vector<uint8_t>(side * side * 3 + 128);
    uint8_t* compressed = nullptr;
    size_t jpeg_bytes = 0;
    std::string id;
    int next = 0;
public:
    Decoder() {
        require(frame && packet && tj, "codec allocation");
        check(tj3Set(tj, TJPARAM_SUBSAMP, TJSAMP_420), "sampling");
        check(tj3Set(tj, TJPARAM_FASTDCT, 0), "precision");
    }
    Decoder(const Decoder&) = delete;
    Decoder& operator=(const Decoder&) = delete;
    void reset() {
        avcodec_free_context(&ctx);
        av_frame_unref(frame);
        id.clear();
        next = 0;
    }
    ~Decoder() {
        reset();
        av_frame_free(&frame);
        av_packet_free(&packet);
        sws_freeContext(scaler);
        tj3Free(compressed);
        tj3Destroy(tj);
    }
    void convert(json_object* h, const std::string& event, const uint8_t*& payload, int& count) {
        const auto start = Clock::now();
        const auto serial = text(h, "id");
        const int seq = bounded(h, "seq", 0, 749);
        const int quality = bounded(h, "level", 65, 92);
        require(event == "frame" && count && !serial.empty() && serial.size() <= 128 &&
            bounded(h, "pts_ms", 0, 30000) == seq * 40, "invalid AVC envelope");
        if (seq == 0) {
            require(!ctx || serial != id, "duplicate first frame");
            reset();
            const AVCodec* codec = avcodec_find_decoder(AV_CODEC_ID_H264);
            require(codec, "missing H.264 decoder");
            ctx = avcodec_alloc_context3(codec);
            require(ctx, "decoder allocation");
            ctx->max_pixels = side * side;
            ctx->thread_count = 1;
            ctx->flags |= AV_CODEC_FLAG_LOW_DELAY;
            ctx->err_recognition = AV_EF_EXPLODE;
            check(avcodec_open2(ctx, codec, nullptr), "open H.264");
            id = serial;
        }
        require(ctx && id == serial && seq == next, "out of order AVC frame");
        // FFmpeg requires padded input, even for the final packet in a turn.
        check(av_new_packet(packet, count), "packet allocation");
        std::memcpy(packet->data, payload, count);
        packet->pts = seq;
        check(avcodec_send_packet(ctx, packet), "send H.264");
        av_packet_unref(packet);
        check(avcodec_receive_frame(ctx, frame), "delayed or malformed H.264");
        require(frame->pts == seq && frame->width == side && frame->height == side &&
            frame->format == AV_PIX_FMT_YUV444P && !frame->decode_error_flags &&
            !(frame->flags & AV_FRAME_FLAG_CORRUPT), "unexpected decoded image");
        if (!scaler)
            scaler = sws_getContext(side, side, AV_PIX_FMT_YUV444P, side, side, AV_PIX_FMT_RGB24,
                                    SWS_BILINEAR, nullptr, nullptr, nullptr);
        require(scaler, "missing colour converter");
        uint8_t* channels[] = {rgb.data(), nullptr, nullptr, nullptr};
        int strides[] = {side * 3, 0, 0, 0};
        require(sws_scale(scaler, frame->data, frame->linesize, 0, side, channels, strides) == side, "RGB conversion");
        av_frame_unref(frame);
        check(tj3Set(tj, TJPARAM_QUALITY, quality), "JPEG quality");
        check(tj3Compress8(tj, rgb.data(), side, side * 3, side, TJPF_RGB, &compressed, &jpeg_bytes), "JPEG compression");
        require(jpeg_bytes > 0 && jpeg_bytes <= max_bytes, "invalid JPEG length");
        ++next;
        json_object_object_del(h, "transport");
        json_object_object_del(h, "level");
        json_object_object_add(h, "hop_bytes", json_object_new_int(count));
        payload = compressed;
        count = static_cast<int>(jpeg_bytes);
        json_object_object_add(h, "bytes", json_object_new_int(count));
        const auto us = std::chrono::duration_cast<std::chrono::microseconds>(Clock::now() - start).count();
        json_object_object_add(h, "relay_ms", json_object_new_double(double(us) / 1000));
    }
};
}
int main() {
#ifdef __APPLE__
    pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0);
#endif
    std::ios_base::sync_with_stdio(false);
    std::cin.tie(nullptr);
    try {
        Decoder decoder;
        std::vector<uint8_t> in(max_bytes);
        std::array<char, 131074> header{};
        while (true) {
            std::cin.getline(header.data(), header.size());
            if (!std::cin.gcount() && std::cin.eof()) break;
            require(std::cin.good() && std::cin.gcount() > 1, "truncated or long header");
            const auto length = static_cast<size_t>(std::cin.gcount() - 1);
            require(std::strlen(header.data()) == length, "NUL in packet header");
            std::unique_ptr<json_tokener, decltype(&json_tokener_free)> tok(json_tokener_new_ex(16), json_tokener_free);
            require(bool(tok), "parser allocation");
            json_tokener_set_flags(tok.get(), JSON_TOKENER_STRICT | JSON_TOKENER_VALIDATE_UTF8);
            Json h(json_tokener_parse_ex(tok.get(), header.data(), static_cast<int>(length)), json_object_put);
            require(h && json_object_is_type(h.get(), json_type_object) &&
                json_tokener_get_parse_end(tok.get()) == length, "invalid JSON");
            auto event = text(h.get(), "event");
            auto count = bounded(h.get(), "bytes", 0, max_bytes);
            const uint8_t* payload = in.data();
            if (count) {
                std::cin.read(reinterpret_cast<char*>(in.data()), count);
                require(std::cin.gcount() == count, "truncated payload");
            }
            json_object* transport = nullptr;
            if (json_object_object_get_ex(h.get(), "transport", &transport)) {
                require(text(h.get(), "transport") == "h264", "unsupported private transport");
                decoder.convert(h.get(), event, payload, count);
                std::cout << json_object_to_json_string_ext(h.get(), JSON_C_TO_STRING_PLAIN);
            } else {
                if (event == "end" || event == "ready" || event == "cancel") decoder.reset();
                std::cout.write(header.data(), length);
            }
            std::cout.put('\n');
            if (count) std::cout.write(reinterpret_cast<const char*>(payload), count);
            std::cout.flush();
            require(bool(std::cout), "output closed");
        }
    } catch (const std::exception& e) {
        std::cerr << "native relay: " << e.what() << '\n';
        return 1;
    }
}
