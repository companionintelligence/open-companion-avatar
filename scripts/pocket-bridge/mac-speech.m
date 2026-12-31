// Local, single-client speech worker. Build with the command in README.md.
// The only transport is stdin / stdout. Each JSON request has one Base64
// response containing 24 kHz mono PCM16. An empty line signals an error.
#import <AVFoundation/AVFoundation.h>
#import <Foundation/Foundation.h>

static AVSpeechSynthesizer *speaker;
static NSDictionary<NSString *, AVSpeechSynthesisVoice *> *voices;
static const size_t maxBytes = 48000 * 60;
static void readNext(void);

static void finish(NSData *bytes) {
    NSString *line = [bytes base64EncodedStringWithOptions:0];
    puts(line ? line.UTF8String : "");
    fflush(stdout);
    readNext();
}

static void synthesize(NSData *request) {
    id args = [NSJSONSerialization JSONObjectWithData:request options:0 error:nil];
    if (![args isKindOfClass:NSDictionary.class] ||
        ![args[@"text"] isKindOfClass:NSString.class] ||
        ![args[@"voice"] isKindOfClass:NSString.class] ||
        ![args[@"text"] length] || [args[@"text"] length] > 2048 ||
        !voices[args[@"voice"]]) {
        finish(nil);
        return;
    }
    AVSpeechUtterance *line = [AVSpeechUtterance speechUtteranceWithString:args[@"text"]];
    line.voice = voices[args[@"voice"]];
    NSMutableData *samples = [NSMutableData data];
    __block double rate = 0;
    __block BOOL failed = NO, ended = NO;
    [speaker writeUtterance:line toBufferCallback:^(AVAudioBuffer *buffer) {
        AVAudioPCMBuffer *pcm = (AVAudioPCMBuffer *)buffer;
        // macOS voices can mark the end with a zero- or one-frame buffer.
        if (ended) return;
        if (pcm.frameLength > 1) {
            if (!rate) rate = pcm.format.sampleRate;
            if (failed || !pcm.floatChannelData || pcm.format.channelCount != 1 ||
                rate != pcm.format.sampleRate || rate < 8000 || rate > 96000 ||
                samples.length / sizeof(float) + pcm.frameLength > 60 * rate) {
                failed = YES;
                return;
            }
            [samples appendBytes:pcm.floatChannelData[0] length:sizeof(float) * pcm.frameLength];
            return;
        }
        ended = YES;
        dispatch_async(dispatch_get_main_queue(), ^{
            size_t count = samples.length / sizeof(float);
            if (failed || !rate || !count) {
                finish(nil);
                return;
            }
            // Resample the entire utterance, preserving fractional offsets
            // across speech chunks. Both avatar and playback use this PCM.
            size_t frames = MIN(maxBytes / 2, llround(count * 24000.0 / rate));
            NSMutableData *out = [NSMutableData dataWithLength:frames * 2];
            const float *src = samples.bytes;
            int16_t *dst = out.mutableBytes;
            for (size_t i = 0; i < frames; i++) {
                double pos = i * rate / 24000.0;
                size_t a = MIN((size_t)pos, count - 1), b = MIN(a + 1, count - 1);
                double x = src[a] + (src[b] - src[a]) * (pos - a);
                dst[i] = (int16_t)lrint(fmax(-1, fmin(1, x)) * 32767);
            }
            finish(out);
        });
    }];
}

static void readNext(void) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        char input[16384];
        if (!fgets(input, sizeof(input), stdin)) exit(0);
        if (!strchr(input, '\n')) exit(1);
        NSData *request = [NSData dataWithBytes:input length:strlen(input)];
        dispatch_async(dispatch_get_main_queue(), ^{ synthesize(request); });
    });
}

int main(void) {
    @autoreleasepool {
        speaker = [[AVSpeechSynthesizer alloc] init];
        NSMutableDictionary *installed = [NSMutableDictionary dictionary];
        for (AVSpeechSynthesisVoice *v in AVSpeechSynthesisVoice.speechVoices) {
            if (([v.name isEqual:@"Daniel"] && [v.language isEqual:@"en-GB"]) ||
                ([v.name isEqual:@"Samantha"] && [v.language isEqual:@"en-US"])) {
                if (!installed[v.name] || v.quality == AVSpeechSynthesisVoiceQualityDefault)
                    installed[v.name] = v;
            }
        }
        voices = [installed copy];
        readNext();
    }
    while (1) @autoreleasepool {
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:1]];
    }
}
