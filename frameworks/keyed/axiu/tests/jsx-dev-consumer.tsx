import { mount } from "../src/axiu";

function Row({ label }: { label: string }) {
  return <p>{label}</p>;
}

export function mountList(target: Element) {
  const labels = ["One", "Two"];
  const app = mount(target, () => <><output>{0}</output>{labels.map(label => <Row key={label} label={label} />)}</>);
  return { app, labels };
}

function checkIntrinsicProps() {
  // @ts-expect-error The selected JSX namespace must reject a non-text ax-text binding.
  return <output ax-text={{ invalid: true }} />;
}
