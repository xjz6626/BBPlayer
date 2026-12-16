const XOR_CODE = 23442827791579n
const MAX_AID = 2251799813685248n
const BASE = 58n
const ALPHABET = 'FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf'

export function bv2av(bvid: string): number {
	const digits = Array.from(bvid)

	;[digits[3], digits[9]] = [digits[9], digits[3]]
	;[digits[4], digits[7]] = [digits[7], digits[4]]

	const encoded = digits
		.slice(3)
		.reduce(
			(value, digit) => value * BASE + BigInt(ALPHABET.indexOf(digit)),
			0n,
		)

	return Number((encoded & (MAX_AID - 1n)) ^ XOR_CODE)
}

export function av2bv(avid: number | bigint): string {
	let encoded = (BigInt(avid) | MAX_AID) ^ XOR_CODE
	const digits = Array.from('BV1000000000')

	for (let index = digits.length - 1; index >= 3; index--) {
		digits[index] = ALPHABET[Number(encoded % BASE)]
		encoded /= BASE
	}

	;[digits[3], digits[9]] = [digits[9], digits[3]]
	;[digits[4], digits[7]] = [digits[7], digits[4]]

	return digits.join('')
}
