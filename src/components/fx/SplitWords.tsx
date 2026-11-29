// A headline whose words rise one after another out of a mask. The animation is CSS (.word in
// styles.css) and starts on the first paint. The text stays ordinary text for screen readers.
export function SplitWords({ text }: { text: string }) {
	const words = text.split(" ");
	return (
		<>
			{words.map((word, index) => (
				<span key={`${word}-${index}`}>
					<span className="word">
						<span style={{ "--i": index } as React.CSSProperties}>{word}</span>
					</span>
					{index < words.length - 1 ? " " : null}
				</span>
			))}
		</>
	);
}
