#include "atto/native/abi.h"

// A second package with a different name, export, implementation and language.
static int32_t invert(const atto_bytes_v1 *input, uint8_t *out, uint64_t cap,
                      uint64_t *size) noexcept {
    if (input->length > cap) return 1;
    for (uint64_t i = 0; i < input->length; ++i)
        out[i] = static_cast<uint8_t>(~input->data[i]);
    *size = input->length;
    return 0;
}

extern "C" const atto_module_v1 *atto_dep_query_v1(void) {
    static const atto_buffer_export_v1 exports[] = {{"invert_blocking", invert}};
    static const atto_buffer_module_v1 module = {
        {{ATTO_DEP_MAJOR, ATTO_DEP_BUFFER_MINOR, sizeof module, 0, "bits_codec", nullptr},
         0, nullptr}, 1, exports
    };
    return &module.base.base;
}
