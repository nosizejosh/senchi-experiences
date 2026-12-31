/** The address behind every Directions button (#1307): any browser's while the page is drawn, then the phone's own maps app. The same on the server and at first in the browser, so nothing changes under a tap */
export function useDirections() {
  const agent = ref('')
  onMounted(() => { agent.value = navigator.userAgent })
  return (words: string, pin?: MapPin | null, name = words) => (pin && agent.value && phoneMaps(pin, name, agent.value)) || mapsLink(words, pin)
}
