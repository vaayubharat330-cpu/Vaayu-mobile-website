// The map plugins look for L and maplibregl on window, so these are set before the plugin is loaded.
import L from 'leaflet';
import maplibregl from 'maplibre-gl';

window.L = L;
window.maplibregl = maplibregl;
