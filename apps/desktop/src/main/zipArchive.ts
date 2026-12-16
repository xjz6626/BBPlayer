import { TextDecoder } from 'node:util'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const UTF8 = 0x0800
const STORED = 0
const DEFLATE = 8
const LOCAL_SIZE = 30
const CENTRAL_SIZE = 46
const END_SIZE = 22
const MAX_PAYLOAD_BYTES = 128 * 1024 * 1024
export const MAX_ZIP_BYTES = MAX_PAYLOAD_BYTES + 1024 * 1024

const decoder = new TextDecoder('utf-8', { fatal: true })

const crcTable = Uint32Array.from({ length: 256 }, (_entry, value) => {
	for (let bit = 0; bit < 8; bit++)
		value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)

	return value
})

function crc32(data: Buffer) {
	let crc = 0xffffffff

	for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]

	return (crc ^ 0xffffffff) >>> 0
}

function checkZip(condition: boolean, message: string) {
	if (!condition) throw new Error(`Invalid ZIP archive: ${message}`)
}

export function writeZip(entries: ReadonlyMap<string, Buffer>) {
	checkZip(entries.size < 0xffff, 'too many entries')
	const fileParts: Buffer[] = []
	const directory: Buffer[] = []
	let offset = 0
	let directorySize = 0
	let expandedSize = 0

	for (const [name, data] of entries) {
		const nameBytes = Buffer.from(name, 'utf8')
		expandedSize += data.length
		checkZip(
			nameBytes.length > 0 && nameBytes.length <= 0xffff,
			'invalid entry name length',
		)
		checkZip(expandedSize <= MAX_PAYLOAD_BYTES, 'expanded size limit exceeded')
		const packed = deflateRawSync(data)
		const method = packed.length < data.length ? DEFLATE : STORED
		const payload = method === DEFLATE ? packed : data
		const crc = crc32(data)
		const local = Buffer.alloc(LOCAL_SIZE)
		local.writeUInt32LE(LOCAL, 0)
		local.writeUInt16LE(20, 4)
		local.writeUInt16LE(UTF8, 6)
		local.writeUInt16LE(method, 8)
		local.writeUInt16LE(0x21, 12) // 1980-01-01
		local.writeUInt32LE(crc, 14)
		local.writeUInt32LE(payload.length, 18)
		local.writeUInt32LE(data.length, 22)
		local.writeUInt16LE(nameBytes.length, 26)

		const central = Buffer.alloc(CENTRAL_SIZE)
		central.writeUInt32LE(CENTRAL, 0)
		central.writeUInt16LE(20, 4)
		local.copy(central, 6, 4, 28)
		central.writeUInt32LE(offset, 42)
		fileParts.push(local, nameBytes, payload)
		directory.push(central, nameBytes)
		offset += local.length + nameBytes.length + payload.length
		directorySize += central.length + nameBytes.length
		checkZip(
			offset + directorySize + END_SIZE <= MAX_ZIP_BYTES,
			'size limit exceeded',
		)
	}

	const end = Buffer.alloc(END_SIZE)
	end.writeUInt32LE(END, 0)
	end.writeUInt16LE(entries.size, 8)
	end.writeUInt16LE(entries.size, 10)
	end.writeUInt32LE(directorySize, 12)
	end.writeUInt32LE(offset, 16)

	return Buffer.concat([...fileParts, ...directory, end])
}

function findEnd(zip: Buffer) {
	const start = zip.length - END_SIZE

	for (let offset = start; offset >= Math.max(0, start - 0xffff); offset--) {
		if (
			zip.readUInt32LE(offset) === END &&
			zip.readUInt16LE(offset + 20) === start - offset
		)
			return offset
	}

	throw new Error('Invalid ZIP archive: missing end of central directory')
}

export function readZip(zip: Buffer) {
	checkZip(
		zip.length >= END_SIZE && zip.length <= MAX_ZIP_BYTES,
		'invalid size',
	)
	const end = findEnd(zip)
	const count = zip.readUInt16LE(end + 10)
	const directoryStart = zip.readUInt32LE(end + 16)
	const directorySize = zip.readUInt32LE(end + 12)
	checkZip(
		zip.readUInt32LE(end + 4) === 0 &&
			zip.readUInt16LE(end + 8) === count &&
			count !== 0xffff &&
			directoryStart + directorySize === end,
		'invalid central directory',
	)

	const entries = new Map<string, Buffer>()
	const regions: { offset: number; end: number }[] = []
	let central = directoryStart
	let expandedSize = 0

	for (let index = 0; index < count; index++) {
		checkZip(
			central + CENTRAL_SIZE <= end && zip.readUInt32LE(central) === CENTRAL,
			'invalid central entry',
		)
		const flags = zip.readUInt16LE(central + 8)
		const method = zip.readUInt16LE(central + 10)
		const crc = zip.readUInt32LE(central + 16)
		const packedSize = zip.readUInt32LE(central + 20)
		const size = zip.readUInt32LE(central + 24)
		const nameSize = zip.readUInt16LE(central + 28)
		const extraSize = zip.readUInt16LE(central + 30)
		const commentSize = zip.readUInt16LE(central + 32)
		const offset = zip.readUInt32LE(central + 42)
		const nameStart = central + CENTRAL_SIZE
		const next = nameStart + nameSize + extraSize + commentSize
		expandedSize += size

		checkZip(
			(flags & ~UTF8) === 0 && (method === STORED || method === DEFLATE),
			'unsupported entry format',
		)
		checkZip(
			nameSize > 0 && next <= end && zip.readUInt16LE(central + 34) === 0,
			'invalid entry metadata',
		)
		checkZip(expandedSize <= MAX_PAYLOAD_BYTES, 'expanded size limit exceeded')
		checkZip(
			offset + LOCAL_SIZE <= directoryStart &&
				zip.readUInt32LE(offset) === LOCAL,
			'invalid local entry',
		)
		checkZip(
			zip
				.subarray(offset + 6, offset + 28)
				.equals(zip.subarray(central + 8, central + 30)),
			'local metadata mismatch',
		)

		const nameBytes = zip.subarray(nameStart, nameStart + nameSize)
		const name = decoder.decode(nameBytes)

		const dataStart =
			offset + LOCAL_SIZE + nameSize + zip.readUInt16LE(offset + 28)

		const dataEnd = dataStart + packedSize
		checkZip(
			dataEnd <= directoryStart &&
				nameBytes.equals(
					zip.subarray(offset + LOCAL_SIZE, offset + LOCAL_SIZE + nameSize),
				),
			'invalid local entry bounds',
		)
		checkZip(!entries.has(name), 'duplicate entry name')

		const packed = zip.subarray(dataStart, dataEnd)

		const data =
			method === STORED
				? Buffer.from(packed)
				: inflateRawSync(packed, { maxOutputLength: size || 1 })

		checkZip(
			data.length === size && crc32(data) === crc,
			'entry checksum or length mismatch',
		)
		entries.set(name, data)
		regions.push({ offset, end: dataEnd })
		central = next
	}

	let nextOffset = 0

	for (const region of regions.sort((a, b) => a.offset - b.offset)) {
		checkZip(
			region.offset === nextOffset,
			'overlapping or unlisted local entries',
		)
		nextOffset = region.end
	}

	checkZip(
		central === end && nextOffset === directoryStart,
		'unexpected trailing entry data',
	)

	return entries
}
