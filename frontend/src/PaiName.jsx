// The name of the AI: a small p and a coloured AI. The I has bars, or you would read "pal".
// Screen readers skip it, so put aria-label="pAI" around it
function PaiName() {
  return <span className="pai-name" aria-hidden="true">p<b>A<i>I</i></b></span>;
}

export default PaiName;
