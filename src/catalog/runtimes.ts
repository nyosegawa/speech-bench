import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { downloadVerified, extractArchive } from './download.ts'
import { ciRunOf, ensureSpeechCppCiBuild } from './ci-build.ts'
import { readSpeechCppBuild, SPEECH_CPP_BUILD_VARIABLE } from './local-build.ts'
import { renameImport } from './pe.ts'
import { ensureSourceBuild, sourceBuildDir, type SourceBuildSpec } from './source-build.ts'
import { runtimesDir } from '../core/paths.ts'
import { platformKey, type PlatformKey } from '../core/platform.ts'

/** One release archive of a runtime and the executable inside it, as a path relative to the unpacked folder. */
interface RuntimeAsset {
  url: string
  sha256: string
  executable: string
  /**
   * A DLL the archive ships that Windows would replace with its own copy in System32, renamed on unpacking: the
   * module that imports it, the name it imports and the name it is given beside that module.
   */
  renamedDll?: { importer: string; dll: string; as: string }
}

/** A runtime's release, with its archive for each system it is measured on; a system without one does not run it. */
export interface RuntimeSpec {
  id: string
  version: string
  assets: Partial<Record<PlatformKey, RuntimeAsset>>
}

/**
 * The runtime a run ran, as its result records it: the id and version of a pinned release, or the release number a
 * build that ran in place of it reports, with the commit it was built from and the run of speech.cpp's CI that built
 * it, null for one built on the machine.
 */
export interface RuntimeIdentity {
  id: string
  version: string
  build: { commit: string; ciRun: number | null } | null
}

export const releaseOf = (spec: Pick<RuntimeSpec, 'id' | 'version'>): RuntimeIdentity => ({ id: spec.id, version: spec.version, build: null })

/** A name of what ran that changes with it: the release, or the release number, commit and CI run of a build. */
export const runtimeTag = ({ version, build }: RuntimeIdentity): string =>
  build === null ? version : `${version}-${build.commit.slice(0, 12)}${build.ciRun === null ? '' : `-ci${build.ciRun}`}`

/** The llama.cpp release Qwen3-ASR is measured in: Metal on the Mac, Vulkan on Windows and Linux. */
export const LLAMA_CPP: RuntimeSpec = {
  id: 'llama.cpp',
  version: 'b11246',
  assets: {
    'darwin-arm64': {
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11246/llama-b11246-bin-macos-arm64.tar.gz',
      sha256: 'b463a0a8b0572e25b5b97647202b7a898a29120bcf3f19aa5a8db4b997f16708',
      executable: 'llama-b11246/llama-server'
    },
    'win32-x64': {
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11246/llama-b11246-bin-win-vulkan-x64.zip',
      sha256: 'a6195668eeaadfa80e9c2ec27875e35125a1b44e94d17e72c8725b7725e5ccd3',
      executable: 'llama-server.exe'
    },
    'linux-x64': {
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11246/llama-b11246-bin-ubuntu-vulkan-x64.tar.gz',
      sha256: 'cd955de6c99dfc2ac0556cd2117fc5726ad42ccb59244e77c8032bd6aecdeeff',
      executable: 'llama-b11246/llama-server'
    }
  }
}

/**
 * CrispASR's prebuilt binaries: Metal on the Mac, Vulkan on Windows. The macOS build requires macOS 26.
 */
export const CRISPASR: RuntimeSpec = {
  id: 'crispasr',
  version: 'v0.8.38',
  assets: {
    'darwin-arm64': {
      url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.38/crispasr-macos.tar.gz',
      sha256: '5a94e4c0d42828f13d9e3123d91dd3ef9871e33e405c3b2e95c5627bbeb24ae1',
      executable: 'crispasr-macos/crispasr'
    },
    'win32-x64': {
      url: 'https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.38/crispasr-windows-x86_64-vulkan.zip',
      sha256: 'cae3f60051379eebf64330accc7c706b65eba169705b85b90d3fcd49f049fcab',
      executable: 'crispasr-windows-x86_64-vulkan/crispasr.exe'
    }
  }
}

const speechCppRelease = (version: string): string => `https://github.com/nyosegawa/speech.cpp/releases/download/v${version}`

/**
 * A release of speech.cpp by its number and the sha256 GitHub gives for each of its archives: the Metal build on a Mac
 * and the Vulkan builds on Windows and on Linux, whose Vulkan build needs the system's libvulkan.so.1.
 */
const speechCppSpec = (version: string, sha256: Readonly<Record<PlatformKey, string>>): RuntimeSpec => ({
  id: 'speech.cpp',
  version: `v${version}`,
  assets: {
    'darwin-arm64': { url: `${speechCppRelease(version)}/speech-${version}-macos-arm64-metal.zip`, sha256: sha256['darwin-arm64'], executable: 'speech' },
    'win32-x64': { url: `${speechCppRelease(version)}/speech-${version}-windows-x64-vulkan.zip`, sha256: sha256['win32-x64'], executable: 'speech.exe' },
    'linux-x64': { url: `${speechCppRelease(version)}/speech-${version}-linux-x64-vulkan.zip`, sha256: sha256['linux-x64'], executable: 'speech' }
  }
})

/**
 * speech.cpp's one executable, `speech`, with the library linked in: `speech worker` runs Qwen3-TTS, Irodori-TTS,
 * Fish Audio Drama 3, Qwen3-ASR, Nemotron 3.5 Transcribe, Cohere Transcribe and the FastConformer models behind the
 * worker protocol, `speech voice` makes voice files and `speech info` reads a model file. 0.13.0 is the first release
 * that reads Cohere Transcribe 2.0's files.
 */
export const SPEECH_CPP: RuntimeSpec = speechCppSpec('0.13.0', {
  'darwin-arm64': '6ca6ae7d317f6ae3827f0b6b3537e186ca4a71f95e6dc767d674e2316f9b4975',
  'win32-x64': 'c617578bf2d595db8eab1f992da1ca971cbfa6c6acb8a261d1419fd6155fe0d8',
  'linux-x64': '6d9bd65c83874e733a42300c7e42c0a72822c7eb3dcbf4a6fa4e6f835690f361'
})

/**
 * The releases of speech.cpp a run can name besides the one it runs by default, so that a release candidate is measured
 * beside the release before it, and a run of an earlier release made again.
 */
export const SPEECH_CPP_RELEASES: readonly RuntimeSpec[] = [
  SPEECH_CPP,
  // 0.11.4 is the first release that reads DeNA's dialogue fine-tunes and Nemotron 3.5 ASR Streaming's files.
  speechCppSpec('0.11.4', {
    'darwin-arm64': 'b7ea49fdc783b91e3f1c32852faec2dc36d9f2e2983d2a656a93fa66973b31b2',
    'win32-x64': '9c3cfd6322824d9bb53637ebb3dc07dea8ff97aaac29f8db1a33d3bc1a785827',
    'linux-x64': '816164cf840d3863f0af1379b9fbd062f4396a45b1db1550df89bf3ffa50d395'
  }),
  // 0.11.3 keeps the activations of language models' FFN down projections in float32's range, which on Vulkan moves
  // those products off NVIDIA's cooperative matrix 2 kernels.
  speechCppSpec('0.11.3', {
    'darwin-arm64': '0131a19b33324603c30598125fa09a9e3a30ad3db3930575a87f075dccee7c4d',
    'win32-x64': 'a62eb1f137626fca98c50a9d44129363299149776732e65b2631c66814e1f865',
    'linux-x64': '29f52d271c2f475e98b38679aebc03d493394912bbd09f24b9d49818ab6cee81'
  }),
  // 0.9.2 reads Nemotron 3.5 Transcribe's files, as 0.9.1 was the first release to.
  speechCppSpec('0.9.2', {
    'darwin-arm64': '6a5bd43efb073a2ac0276df4c6673bc77093f463b3514fcc8288250fc1c7d487',
    'win32-x64': '982137ee3f6bc3815651521edf38f8d92136c2bc2181e6e242824ee939851de1',
    'linux-x64': '525d40703ee1cd22c7140bcf3fb486a61a5e17fcc1c9de32ae5a74c44f8e72f4'
  }),
  // 0.8.8 is the first release that reads Drama 3's files, and 0.8.7 the first that reads Irodori-TTS v4 Large's.
  speechCppSpec('0.8.8', {
    'darwin-arm64': '5d9e8d7b42321b000b98d2d35cb938ad547a607f227520d74467c9c4fea25416',
    'win32-x64': 'f7bcb9a08f6eba45dbe921fdd481301c6d140d44235d4ed3b6e09b85d0147361',
    'linux-x64': '7521c9728b1d8eaf4e23c5781a7c035158674ee8bef62446ebbaf61d1a826426'
  }),
  speechCppSpec('0.8.4', {
    'darwin-arm64': '8e2cca3630f7d82b55236d5246f7de5045bf7f11ac14a36e965e5628cfbcbe6a',
    'win32-x64': 'c35e75e64b170d69c2249fc32a82ae6e1a16170f2064eeb60cf815d3a5d65001',
    'linux-x64': '91696bae75761950297586be8b8c409d706da193d29074718517bdb96e1180d6'
  }),
  speechCppSpec('0.8.2', {
    'darwin-arm64': '9357a7a043910a177e847bb59b422b0b87b3faedcdd8d95ada5be8992726d499',
    'win32-x64': '2e94fae3629404013a5d5b391f363f8499429055a3c778891bb5dbe7daf077c0',
    'linux-x64': '852c0bf0781c4308129447f6dffe701e776388497bd6fc0567eef47cafb52464'
  })
]

/**
 * speech.cpp's executable and what a run records of it, from the build `named`, or the one SPEECH_BENCH_SPEECH_CPP
 * names when it is null: a pinned release by its tag, such as `v0.8.4`, a local build directory or a run of
 * speech.cpp's CI as `ci:<run id>`, checked again for each run; the pinned release when neither names one.
 */
export async function ensureSpeechCpp(named: string | null = null): Promise<{ executable: string; runtime: RuntimeIdentity }> {
  named ??= process.env[SPEECH_CPP_BUILD_VARIABLE]?.trim() || null
  if (!named) return { executable: await ensureRuntime(SPEECH_CPP), runtime: releaseOf(SPEECH_CPP) }
  if (/^v\d+\.\d+\.\d+$/.test(named)) {
    const release = SPEECH_CPP_RELEASES.find((spec) => spec.version === named)
    if (!release) throw new Error(`speech.cpp ${named} is not pinned; the bench runs ${SPEECH_CPP_RELEASES.map((spec) => spec.version).join(', ')}`)
    return { executable: await ensureRuntime(release), runtime: releaseOf(release) }
  }
  const ciRun = ciRunOf(named)
  const build = ciRun === null ? readSpeechCppBuild(named, platformKey()) : await ensureSpeechCppCiBuild(ciRun, platformKey())
  return { executable: build.executable, runtime: { id: SPEECH_CPP.id, version: build.version, build: { commit: build.commit, ciRun } } }
}

const NEMO_SPEECH_RELEASE = 'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.2.0'

/**
 * NVIDIA's NeMo-Speech.cpp, whose `nemo-speech serve` runs NeMo's FastConformer models behind OpenAI's
 * transcription API: Metal on the Mac, Vulkan on Windows. The hashes are the release's own .sha256 files.
 */
export const NEMO_SPEECH_CPP: RuntimeSpec = {
  id: 'nemo-speech.cpp',
  version: 'v0.2.0',
  assets: {
    'darwin-arm64': {
      url: `${NEMO_SPEECH_RELEASE}/nemo-speech-0.2.0-macos-aarch64-metal.tar.gz`,
      sha256: '5cb02ba7c04f0b5585ce5cde9c830be5f0b7dfb4c83083c500109c381b4f2da9',
      executable: 'nemo-speech-0.2.0-macos-aarch64-metal/bin/nemo-speech'
    },
    'win32-x64': {
      url: `${NEMO_SPEECH_RELEASE}/nemo-speech-0.2.0-windows-x86_64-vulkan.zip`,
      sha256: 'edf15a04ba98740aa0ab75ae4681ac7ad0a488b22b35ce2cbebd10590bb1c1e1',
      executable: 'nemo-speech-0.2.0-windows-x86_64-vulkan/bin/nemo-speech.exe'
    }
  }
}

/**
 * NeMo-Speech.cpp at the commit that fixed its speech-LLM (SALM) transcription after adding it, which no release has:
 * v0.2.0 is the latest (2026-10-29), and the nightly prerelease is deleted and published again from main whenever main
 * moves. The bench builds the commit itself as the release workflow builds the macOS Metal archive, with the
 * metal-server preset and SentencePiece built statically by the repository's script, but without the text
 * normalization the archive also carries, which the bench never asks for.
 */
export const NEMO_SPEECH_CPP_SALM: SourceBuildSpec = {
  id: 'nemo-speech.cpp',
  repository: 'https://github.com/NVIDIA/NeMo-Speech.cpp',
  commit: '66d50d91b75a406becd95fbaf39d2c9c13e95d7c',
  submodules: ['llama.cpp', 'third_party/cpp-httplib'],
  prepare: ['scripts/build_sentencepiece_static.sh'],
  presets: {
    'darwin-arm64': {
      preset: 'metal-server',
      definitions: ['-DGGML_NATIVE=OFF', '-DNEMO_SPEECH_BUILD_GRPC=OFF', '-DNEMO_SPEECH_WITH_GRPC=OFF', '-DCMAKE_OSX_DEPLOYMENT_TARGET=13.3'],
      buildDir: 'build/metal-server'
    }
  },
  executable: 'bin/nemo-speech'
}

/** The release number in what `nemo-speech --version` prints, `nemo-speech 0.2.0`, or null for anything else. */
export function parseNemoSpeechVersion(output: string): string | null {
  return /^nemo-speech (\d+\.\d+\.\d+\S*)$/.exec(output.trim())?.[1] ?? null
}

/**
 * The executable of the build of NeMo-Speech.cpp that has SALM, built first when it is not there, and what a run
 * records of it: the release number it reports and the commit it was built from.
 */
export function ensureNemoSpeechSalm(): { executable: string; runtime: RuntimeIdentity } {
  const executable = ensureSourceBuild(NEMO_SPEECH_CPP_SALM)
  const printed = execFileSync(executable, ['--version'], { encoding: 'utf8', windowsHide: true })
  const version = parseNemoSpeechVersion(printed)
  if (version === null) throw new Error(`${executable} --version printed ${JSON.stringify(printed.trim())}, not NeMo-Speech.cpp's version; remove ${sourceBuildDir(NEMO_SPEECH_CPP_SALM)} to build it again`)
  return { executable, runtime: { id: NEMO_SPEECH_CPP_SALM.id, version, build: { commit: NEMO_SPEECH_CPP_SALM.commit, ciRun: null } } }
}

/** audio.cpp's prebuilt server: Metal on the Mac, Vulkan on Windows. It runs Irodori-TTS for measuring only. */
export const AUDIO_CPP: RuntimeSpec = {
  id: 'audio.cpp',
  version: 'v0.9.0',
  assets: {
    'darwin-arm64': {
      url: 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.0/audio-v0.9.0-bin-macos-arm64-metal.tar.gz',
      sha256: '7cea9219d5f06475011c5d225d71d988cecef633ff7d098ee8a4c7b08583b1b4',
      executable: 'audiocpp_server'
    },
    'win32-x64': {
      url: 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.0/audio-v0.9.0-bin-windows-x64-vulkan.zip',
      sha256: 'f884538138e44528a0bf17bb75dbe7ff7350cb91a14cb72c3e9cc1d4a31d6f1f',
      executable: 'audiocpp_server.exe'
    }
  }
}

/**
 * sherpa-onnx's Node addon with ONNX Runtime beside it, the prebuilt npm packages taken as archives so that
 * the bench keeps no runtime dependency. It computes speaker embeddings in this process: sherpa-onnx ships no
 * command that prints an embedding for a file (v1.13.8). The hashes are of the npm tarballs, whose sha512
 * matched the registry's integrity on 2026-10-01.
 */
export const SHERPA_ONNX: RuntimeSpec = {
  id: 'sherpa-onnx',
  version: '1.13.8',
  assets: {
    'darwin-arm64': {
      url: 'https://registry.npmjs.org/sherpa-onnx-darwin-arm64/-/sherpa-onnx-darwin-arm64-1.13.8.tgz',
      sha256: 'e1abc1d9676478996574de922e55714d80b4500b860bc4e7349aa01cd0ea4929',
      executable: 'package/sherpa-onnx.node'
    },
    'win32-x64': {
      url: 'https://registry.npmjs.org/sherpa-onnx-win-x64/-/sherpa-onnx-win-x64-1.13.8.tgz',
      sha256: 'fe522f02a5c113c2567a43982107ef41ae517f9a431931e90731e7e4d4341073',
      executable: 'package/sherpa-onnx.node',
      // Windows 11 keeps ONNX Runtime 1.17 as System32\onnxruntime.dll and loads it in place of the 1.28.2 beside
      // the addon, wherever the addon is loaded from, which then stops at the API version sherpa-onnx asks for.
      renamedDll: { importer: 'package/sherpa-onnx-c-api.dll', dll: 'onnxruntime.dll', as: 'sherpa-ort.dll' }
    },
    'linux-x64': {
      url: 'https://registry.npmjs.org/sherpa-onnx-linux-x64/-/sherpa-onnx-linux-x64-1.13.8.tgz',
      sha256: '13291bcd825da5858ca27a35443e9a2c229a40616c0910086de2db12c5c9312c',
      executable: 'package/sherpa-onnx.node'
    }
  }
}

/** One npm package taken as its tarball and pinned by its sha256, whose sha512 matched the registry's integrity. */
interface NpmPackage {
  name: string
  version: string
  sha256: string
}

/**
 * A JavaScript library run in this process with every package it imports, each pinned as its npm tarball and
 * unpacked into a node_modules tree, so that Node resolves the imports among them and the bench keeps no runtime
 * dependency. It runs alike on every system.
 */
export interface LibrarySpec {
  id: string
  version: string
  /** The package the library is imported from first, then those it imports. */
  packages: NpmPackage[]
}

const tarballUrl = (npm: NpmPackage): string => `https://registry.npmjs.org/${npm.name}/-/${npm.name.split('/').at(-1)}-${npm.version}.tgz`

/** hyparquet, which reads Parquet files in plain JavaScript, Snappy included, for the copy of Common Voice. Hashes of 2026-10-02. */
export const HYPARQUET: LibrarySpec = {
  id: 'hyparquet',
  version: '1.31.2',
  packages: [{ name: 'hyparquet', version: '1.31.2', sha256: '13ccf3c38db5fc94151092783790d6a8550561f99828d57a014dfbf7c8b9d1f7' }]
}

/**
 * mpg123 built to WebAssembly, which decodes the MP3 of Common Voice to the same samples on every machine, where a
 * decoder built for each system could differ. Hashes of 2026-10-02.
 */
export const MPG123_DECODER: LibrarySpec = {
  id: 'mpg123-decoder',
  version: '1.0.3',
  packages: [
    { name: 'mpg123-decoder', version: '1.0.3', sha256: '5207b35109ec884e7d47ab89b670bc86438399f681e1a6c26716003b3949cc5c' },
    { name: '@wasm-audio-decoders/common', version: '9.0.7', sha256: '052220a48a739f2de5419d35dd393ebd89b06ffa2b69f4e9cd6742bfd7c37070' },
    { name: '@eshaz/web-worker', version: '1.2.2', sha256: '92af6282372f58bba0bc3afbb6df63136e3efd9ab9afa4262be0de0d6ccb682d' },
    { name: 'simple-yenc', version: '1.0.4', sha256: '52151d29797654e08019f3d45e5f22c16ebc3c356258b00926aa4db636012fbd' }
  ]
}

/**
 * The URL of a module that exports what the library's first package exports, downloading and unpacking its
 * packages first when they are not there. The folder is renamed into place only once complete.
 */
export async function ensureLibrary(spec: LibrarySpec): Promise<string> {
  const folder = path.join(runtimesDir(), `${spec.id}-${spec.version}`)
  const entry = path.join(folder, 'entry.mjs')
  if (fs.existsSync(folder)) {
    if (!fs.existsSync(entry)) throw new Error(`${folder} has no entry.mjs; remove the folder to unpack the library again`)
    return pathToFileURL(entry).href
  }
  process.stderr.write(`  downloading ${spec.id} ${spec.version}\n`)
  fs.mkdirSync(runtimesDir(), { recursive: true })
  const work = fs.mkdtempSync(path.join(runtimesDir(), '.work-'))
  try {
    const staged = path.join(work, 'library')
    for (const [index, npm] of spec.packages.entries()) {
      const archive = path.join(work, `${index}.tgz`)
      await downloadVerified(tarballUrl(npm), archive, npm.sha256)
      const unpacked = path.join(work, `unpacked-${index}`)
      extractArchive(archive, unpacked)
      const target = path.join(staged, 'node_modules', ...npm.name.split('/'))
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.renameSync(path.join(unpacked, 'package'), target)
    }
    fs.writeFileSync(path.join(staged, 'entry.mjs'), `export * from '${spec.packages[0]!.name}'\n`)
    fs.renameSync(staged, folder)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  return pathToFileURL(entry).href
}

/** The runtime's archive for `platform`, refusing a system the runtime is not measured on. */
export function assetFor(spec: RuntimeSpec, platform: PlatformKey): RuntimeAsset {
  const asset = spec.assets[platform]
  if (!asset) throw new Error(`${spec.id} ${spec.version} is not measured on ${platform}; it runs on ${Object.keys(spec.assets).join(' and ')}`)
  return asset
}

/**
 * The executable of the runtime on this machine, downloading and unpacking its release first when it is not
 * there. The unpacked folder is renamed into place only once complete, so a folder that exists is whole.
 */
export async function ensureRuntime(spec: RuntimeSpec): Promise<string> {
  const asset = assetFor(spec, platformKey())
  const folder = path.join(runtimesDir(), `${spec.id}-${spec.version}`)
  const executable = path.join(folder, asset.executable)
  const renamed = asset.renamedDll ? { ...asset.renamedDll, file: path.join(path.dirname(asset.renamedDll.importer), asset.renamedDll.as) } : null
  if (fs.existsSync(folder)) {
    for (const file of [asset.executable, ...(renamed ? [renamed.file] : [])]) {
      if (!fs.existsSync(path.join(folder, file))) throw new Error(`${folder} has no ${file}; remove the folder to unpack the release again`)
    }
    return executable
  }
  process.stderr.write(`  downloading ${spec.id} ${spec.version}\n`)
  // The work folder sits beside the target, because a rename across volumes fails.
  fs.mkdirSync(runtimesDir(), { recursive: true })
  const work = fs.mkdtempSync(path.join(runtimesDir(), '.work-'))
  try {
    const archive = path.join(work, path.basename(new URL(asset.url).pathname))
    await downloadVerified(asset.url, archive, asset.sha256)
    const unpacked = path.join(work, 'unpacked')
    extractArchive(archive, unpacked)
    if (!fs.existsSync(path.join(unpacked, asset.executable))) throw new Error(`${asset.url} has no ${asset.executable}`)
    // audio.cpp's macOS archive stores its binaries without the executable bit (v0.8.2).
    fs.chmodSync(path.join(unpacked, asset.executable), 0o755)
    if (renamed) {
      renameImport(path.join(unpacked, renamed.importer), renamed.dll, renamed.as)
      fs.renameSync(path.join(unpacked, path.dirname(renamed.importer), renamed.dll), path.join(unpacked, renamed.file))
    }
    fs.renameSync(unpacked, folder)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  return executable
}
